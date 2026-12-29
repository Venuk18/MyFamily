import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { MessageListenButton } from "../components/MessageListenButton";
import { MessageTranslateControl } from "../components/MessageTranslateButton";
import { NewChatPickerModal } from "../components/NewChatPickerModal";
import { ChatListSkeleton, MessageListSkeleton } from "../components/Skeleton";
import { VoiceMicRecorder } from "../components/VoiceMicRecorder";
import { detectClientScriptLanguage, getLanguageShortLabel } from "../lib/i18n";
import { useAuth } from "../context/AuthContext";
import {
  createConversation,
  getMyProfile,
  getProactiveConversationMessages,
  listConversationMessages,
  listMyContacts,
  listMyConversations,
  listProactiveConversations,
  markConversationRead,
  replyToProactiveConversation,
  sendConversationMessage,
  shareExperienceToGroup,
  SUPPORTED_LANGUAGES,
  toggleMessageReaction,
} from "../lib/api";
import { useTtsPlayerStore } from "../store/ttsPlayerStore";
import type {
  AssistantConversationSummary,
  ConversationRecord,
  MessageRecord,
} from "../lib/api";
import { supabase } from "../lib/supabase";

const QUICK_REACTIONS = ["❤️", "👍", "😂", "😮", "🙏"];
const PAGE_SIZE = 40;
const SENDER_COLORS = ["#1b7f5a", "#c2593b", "#2563eb", "#7c3aed", "#0d9488", "#b45309"];

function senderTone(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return SENDER_COLORS[hash % SENDER_COLORS.length];
}

function getInitials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

function formatSmartTime(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const now = new Date();
  if (dt.toDateString() === now.toDateString()) {
    return dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  if (dt.toDateString() === yest.toDateString()) return "Yesterday";
  const diffDays = Math.floor((now.getTime() - dt.getTime()) / 86_400_000);
  if (diffDays < 7) {
    return dt.toLocaleDateString([], { weekday: "short" });
  }
  return dt.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function RealChatPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialConvParam = searchParams.get("conv");
  const initialAssistantParam = searchParams.get("assistant");
  const highlightMsgParam = searchParams.get("msg");

  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConvParam);
  const [selectedAssistantFamilyId, setSelectedAssistantFamilyId] = useState<string | null>(
    initialAssistantParam,
  );
  const [assistantReplyDraft, setAssistantReplyDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<MessageRecord | null>(null);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<{
    url: string;
    type: "image" | "file";
    name: string;
  } | null>(null);
  const [transcribedBanner, setTranscribedBanner] = useState<{
    language?: string | null;
    previousDraft: string;
  } | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(
    Boolean(initialConvParam || initialAssistantParam),
  );
  const [showNewModal, setShowNewModal] = useState(false);
  const [chatFilter, setChatFilter] = useState<"all" | "unread" | "group" | "direct">("all");
  const [sharedMsgIds, setSharedMsgIds] = useState<Record<string, string>>({});
  const [sendError, setSendError] = useState<string | null>(null);
  const [olderMessagesByConv, setOlderMessagesByConv] = useState<Record<string, MessageRecord[]>>({});
  const [hasMoreByConv, setHasMoreByConv] = useState<Record<string, boolean>>({});
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [convLangOverrides, setConvLangOverrides] = useState<Record<string, string>>({});
  const [autoTranslate, setAutoTranslate] = useState(false);
  const [grandparentMode, setGrandparentMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("myfamily.grandparentMode") === "true";
    } catch {
      return false;
    }
  });
  const setPlaybackSpeed = useTtsPlayerStore((s) => s.setPlaybackSpeed);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastTypingBroadcastRef = useRef(0);
  const typingChannelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const typingTimersRef = useRef<Record<string, number>>({});

  const conversationsQuery = useQuery({
    queryKey: ["real-conversations"],
    queryFn: listMyConversations,
    staleTime: 20_000,
  });

  const contactsQuery = useQuery({
    queryKey: ["my-contacts"],
    queryFn: () => listMyContacts(),
    staleTime: 60_000,
  });

  const proactiveConvsQuery = useQuery({
    queryKey: ["proactive-conversations"],
    queryFn: listProactiveConversations,
    staleTime: 30_000,
  });

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
    staleTime: 5 * 60_000,
  });
  const preferredLanguage = profileQuery.data?.preferred_language || "en-IN";
  const myDisplayName =
    profileQuery.data?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    "Someone";

  const proactiveConversations: AssistantConversationSummary[] = proactiveConvsQuery.data ?? [];
  const activeAssistantConv = selectedAssistantFamilyId
    ? proactiveConversations.find((c) => c.family_id === selectedAssistantFamilyId) ?? {
        id: `assistant-${selectedAssistantFamilyId}`,
        family_id: selectedAssistantFamilyId,
        family_name: "MyFamily Assistant",
        status: "active" as const,
        unread_count: 0,
      }
    : null;

  const assistantMsgsQuery = useQuery({
    queryKey: ["proactive-messages", selectedAssistantFamilyId],
    queryFn: async () => {
      const msgs = await getProactiveConversationMessages(selectedAssistantFamilyId!, true);
      queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] });
      return msgs;
    },
    enabled: Boolean(selectedAssistantFamilyId),
  });

  const replyAssistantMutation = useMutation({
    mutationFn: ({ familyId, content }: { familyId: string; content: string }) =>
      replyToProactiveConversation(familyId, content),
    onSuccess: async () => {
      setAssistantReplyDraft("");
      await queryClient.invalidateQueries({
        queryKey: ["proactive-messages", selectedAssistantFamilyId],
      });
      await queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] });
    },
  });

  // Assistant DM Realtime
  useEffect(() => {
    if (!supabase || !user?.id) return;
    const ch = supabase
      .channel(`assistant-dm-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "assistant_conversations",
          filter: `user_id=eq.${user.id}`,
        },
        () => queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] }),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "assistant_messages",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] });
          if (selectedAssistantFamilyId) {
            queryClient.invalidateQueries({
              queryKey: ["proactive-messages", selectedAssistantFamilyId],
            });
          }
        },
      )
      .subscribe();
    return () => {
      supabase?.removeChannel(ch);
    };
  }, [user?.id, selectedAssistantFamilyId, queryClient]);

  const conversations = useMemo(() => {
    return [...(conversationsQuery.data ?? [])].sort((a, b) => {
      const ta = a.last_message?.created_at ?? a.updated_at ?? a.created_at;
      const tb = b.last_message?.created_at ?? b.updated_at ?? b.created_at;
      return tb.localeCompare(ta);
    });
  }, [conversationsQuery.data]);

  const activeConv: ConversationRecord | null =
    conversations.find((c) => c.id === selectedConvId) ?? conversations[0] ?? null;
  const activeTargetLanguage =
    (activeConv && convLangOverrides[activeConv.id]) || preferredLanguage;

  useEffect(() => {
    if (initialConvParam && conversations.some((c) => c.id === initialConvParam)) {
      setSelectedConvId(initialConvParam);
      setMobileShowThread(true);
    }
  }, [initialConvParam, conversations]);

  useEffect(() => {
    setReplyingTo(null);
    setActiveReactionMsgId(null);
    setSendError(null);
    setTypingUsers({});
  }, [activeConv?.id]);

  const messagesQuery = useQuery({
    queryKey: ["real-messages", activeConv?.id],
    queryFn: async () => {
      const page = await listConversationMessages(activeConv!.id, PAGE_SIZE);
      setHasMoreByConv((prev) => ({ ...prev, [activeConv!.id]: page.length >= PAGE_SIZE }));
      return page;
    },
    enabled: Boolean(activeConv?.id),
    staleTime: 15_000,
  });

  const messages = useMemo(() => {
    if (!activeConv) return [];
    const older = olderMessagesByConv[activeConv.id] ?? [];
    const latest = messagesQuery.data ?? [];
    const seen = new Set<string>();
    const combined: MessageRecord[] = [];
    for (const m of [...older, ...latest]) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        combined.push(m);
      }
    }
    return combined;
  }, [activeConv, olderMessagesByConv, messagesQuery.data]);

  // Mark conversation read when opened or new message arrives
  useEffect(() => {
    if (!activeConv?.id || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (activeConv.unread_count > 0 || (latest && latest.sender_id !== user?.id)) {
      markConversationRead(activeConv.id, latest.id)
        .then(() => {
          queryClient.setQueryData<ConversationRecord[]>(["real-conversations"], (old) =>
            old?.map((c) => (c.id === activeConv.id ? { ...c, unread_count: 0 } : c)),
          );
        })
        .catch(() => {
          // ignore transient read-receipt error
        });
    }
  }, [activeConv?.id, activeConv?.unread_count, messages.length, user?.id, queryClient]);

  // Realtime sync + live typing indicator broadcast channel
  useEffect(() => {
    if (!supabase || !activeConv?.id) return;
    const convId = activeConv.id;

    const channel = supabase
      .channel(`conv-live-${convId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["real-messages", convId] });
          queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["real-messages", convId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "conversation_participants",
          filter: `conversation_id=eq.${convId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
        },
      )
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const uid = typeof payload?.user_id === "string" ? payload.user_id : "";
        const name = typeof payload?.name === "string" ? payload.name : "Someone";
        if (!uid || uid === user?.id) return;
        setTypingUsers((prev) => ({ ...prev, [uid]: name }));
        if (typingTimersRef.current[uid]) {
          window.clearTimeout(typingTimersRef.current[uid]);
        }
        typingTimersRef.current[uid] = window.setTimeout(() => {
          setTypingUsers((prev) => {
            const next = { ...prev };
            delete next[uid];
            return next;
          });
        }, 3200);
      })
      .subscribe();

    typingChannelRef.current = channel;
    return () => {
      typingChannelRef.current = null;
      supabase?.removeChannel(channel);
      Object.values(typingTimersRef.current).forEach((t) => window.clearTimeout(t));
      typingTimersRef.current = {};
    };
  }, [activeConv?.id, user?.id, queryClient]);

  useEffect(() => {
    if (highlightMsgParam) {
      const el = document.getElementById(`real-msg-${highlightMsgParam}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeConv?.id, messagesQuery.data?.length, highlightMsgParam]);

  function broadcastTyping() {
    if (!typingChannelRef.current || !user?.id) return;
    const now = Date.now();
    if (now - lastTypingBroadcastRef.current < 1600) return;
    lastTypingBroadcastRef.current = now;
    void typingChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { user_id: user.id, name: myDisplayName.split(" ")[0] },
    });
  }

  async function handleLoadEarlier() {
    if (!activeConv || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldest = messages[0];
      const olderPage = await listConversationMessages(activeConv.id, PAGE_SIZE, oldest.created_at);
      setHasMoreByConv((prev) => ({ ...prev, [activeConv.id]: olderPage.length >= PAGE_SIZE }));
      setOlderMessagesByConv((prev) => ({
        ...prev,
        [activeConv.id]: [...olderPage, ...(prev[activeConv.id] ?? [])],
      }));
    } catch {
      // keep existing messages intact
    } finally {
      setLoadingOlder(false);
    }
  }

  // Optimistic message sending with automatic rollback on failure
  const sendMutation = useMutation({
    mutationFn: (vars: {
      convId: string;
      content: string;
      attachment_url?: string | null;
      attachment_type?: "image" | "file" | null;
      attachment_name?: string | null;
      reply_to_message_id?: string | null;
      tempId: string;
    }) =>
      sendConversationMessage(vars.convId, {
        content: vars.content,
        attachment_url: vars.attachment_url ?? null,
        attachment_type: vars.attachment_type ?? null,
        attachment_name: vars.attachment_name ?? null,
        reply_to_message_id: vars.reply_to_message_id ?? null,
      }),
    onMutate: async (vars) => {
      setSendError(null);
      await queryClient.cancelQueries({ queryKey: ["real-messages", vars.convId] });
      const previous = queryClient.getQueryData<MessageRecord[]>(["real-messages", vars.convId]) ?? [];
      const optimistic: MessageRecord = {
        id: vars.tempId,
        conversation_id: vars.convId,
        sender_id: user?.id ?? "me",
        content: vars.content,
        attachment_url: vars.attachment_url ?? null,
        attachment_type: vars.attachment_type ?? null,
        attachment_name: vars.attachment_name ?? null,
        reply_to_message_id: vars.reply_to_message_id ?? null,
        reply_to: replyingTo
          ? {
              id: replyingTo.id,
              sender_id: replyingTo.sender_id,
              sender_name: replyingTo.sender?.full_name || "Member",
              content: replyingTo.content.slice(0, 140),
              attachment_type: replyingTo.attachment_type ?? null,
            }
          : null,
        reactions: {},
        created_at: new Date().toISOString(),
        sender: { id: user?.id ?? "me", full_name: myDisplayName },
      };
      queryClient.setQueryData<MessageRecord[]>(["real-messages", vars.convId], [
        ...previous,
        optimistic,
      ]);
      setDraft("");
      setPendingAttachment(null);
      setTranscribedBanner(null);
      setReplyingTo(null);
      return { previous, convId: vars.convId };
    },
    onSuccess: (saved, vars) => {
      queryClient.setQueryData<MessageRecord[]>(["real-messages", vars.convId], (curr) => {
        const list = curr ?? [];
        return list.map((m) => (m.id === vars.tempId ? saved : m));
      });
      void queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
    },
    onError: (err, vars, context) => {
      if (context) {
        queryClient.setQueryData(["real-messages", context.convId], context.previous);
      }
      setDraft(vars.content);
      setSendError(err instanceof Error ? err.message : "Could not send message. Please retry.");
    },
  });

  const reactionMutation = useMutation({
    mutationFn: ({ convId, messageId, emoji }: { convId: string; messageId: string; emoji: string }) =>
      toggleMessageReaction(convId, messageId, emoji),
    onMutate: async ({ convId, messageId, emoji }) => {
      setActiveReactionMsgId(null);
      const previous = queryClient.getQueryData<MessageRecord[]>(["real-messages", convId]);
      if (previous && user?.id) {
        queryClient.setQueryData<MessageRecord[]>(
          ["real-messages", convId],
          previous.map((m) => {
            if (m.id !== messageId) return m;
            const nextReactions: Record<string, string[]> = { ...(m.reactions ?? {}) };
            const list = nextReactions[emoji] ?? [];
            if (list.includes(user.id)) {
              const filtered = list.filter((id) => id !== user.id);
              if (filtered.length > 0) nextReactions[emoji] = filtered;
              else delete nextReactions[emoji];
            } else {
              nextReactions[emoji] = [...list, user.id];
            }
            return { ...m, reactions: nextReactions };
          }),
        );
      }
      return { previous, convId };
    },
    onSuccess: (res, vars) => {
      queryClient.setQueryData<MessageRecord[]>(["real-messages", vars.convId], (curr) =>
        curr?.map((m) => (m.id === res.message_id ? { ...m, reactions: res.reactions } : m)),
      );
    },
    onError: (err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["real-messages", context.convId], context.previous);
      }
      setSendError(err instanceof Error ? err.message : "Could not save reaction.");
    },
  });

  const startDirectFromSearchMutation = useMutation({
    mutationFn: (peerId: string) =>
      createConversation({ kind: "direct", participant_ids: [peerId] }),
    onSuccess: async (conv) => {
      setSearchQuery("");
      await queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
      setSelectedAssistantFamilyId(null);
      setSelectedConvId(conv.id);
      setMobileShowThread(true);
    },
  });

  function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingAttachment({
          url: reader.result,
          type: file.type.startsWith("image/") ? "image" : "file",
          name: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  function handleTranscribed(text: string, detectedLanguage?: string | null) {
    setTranscribedBanner({ language: detectedLanguage, previousDraft: draft });
    setDraft((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
  }

  function handleDiscardTranscription() {
    if (transcribedBanner) {
      setDraft(transcribedBanner.previousDraft);
      setTranscribedBanner(null);
    }
  }

  function handleSendSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConv || (!draft.trim() && !pendingAttachment)) return;
    sendMutation.mutate({
      convId: activeConv.id,
      content: draft.trim(),
      attachment_url: pendingAttachment?.url ?? null,
      attachment_type: pendingAttachment?.type ?? null,
      attachment_name: pendingAttachment?.name ?? null,
      reply_to_message_id: replyingTo?.id ?? null,
      tempId: `temp-${Date.now()}`,
    });
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (chatFilter === "unread" && c.unread_count <= 0) return false;
      if (chatFilter === "group" && c.kind !== "group") return false;
      if (chatFilter === "direct" && c.kind !== "direct") return false;
      if (normalizedQuery) {
        const inTitle = c.title.toLowerCase().includes(normalizedQuery);
        const inLast = (c.last_message?.content ?? "").toLowerCase().includes(normalizedQuery);
        const inMember = c.participants.some((p) =>
          `${p.full_name} ${p.username ?? ""}`.toLowerCase().includes(normalizedQuery),
        );
        return inTitle || inLast || inMember;
      }
      return true;
    });
  }, [conversations, chatFilter, normalizedQuery]);

  const matchingContacts = useMemo(() => {
    if (!normalizedQuery) return [];
    return (contactsQuery.data ?? []).filter((c) =>
      `${c.full_name} ${c.username ?? ""}`.toLowerCase().includes(normalizedQuery),
    );
  }, [contactsQuery.data, normalizedQuery]);

  const typingNames = Object.values(typingUsers);

  const myLastMsg = [...messages].reverse().find((m) => m.sender_id === user?.id);
  const readByOthers =
    myLastMsg && activeConv
      ? activeConv.participants.filter(
          (p) => p.user_id !== user?.id && p.last_read_at >= myLastMsg.created_at,
        )
      : [];

  return (
    <div className={`chat-workspace mf-chat-v2 ${grandparentMode ? "mf-gp-mode" : ""}`}>
      <aside className={`chat-sidebar-pane ${mobileShowThread ? "chat-pane-hidden-mobile" : ""}`}>
        <div className="chat-sidebar-head">
          <h2>Messages</h2>
          <button
            type="button"
            className="mf-icon-fab"
            aria-label="New chat"
            title="New chat"
            onClick={() => setShowNewModal(true)}
          >
            <Plus size={18} />
          </button>
        </div>

        <div className="chat-search-box mf-sidebar-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search chats or contacts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search chats or contacts"
          />
          {searchQuery && (
            <button
              type="button"
              className="chat-search-clear"
              aria-label="Clear search"
              onClick={() => setSearchQuery("")}
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="chat-filter-pills" role="tablist" aria-label="Filter conversations">
          {(["all", "unread", "group", "direct"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={chatFilter === tab}
              className={`mf-filter-chip ${chatFilter === tab ? "is-active" : ""}`}
              onClick={() => setChatFilter(tab)}
            >
              {tab === "all"
                ? "All"
                : tab === "unread"
                  ? "Unread"
                  : tab === "group"
                    ? "Groups"
                    : "Direct"}
            </button>
          ))}
        </div>

        <div className="chat-list-scroll">
          {conversationsQuery.isPending ? (
            <ChatListSkeleton rows={6} />
          ) : conversationsQuery.isError ? (
            <div className="status-banner status-error" style={{ margin: 12 }}>
              {conversationsQuery.error instanceof Error
                ? conversationsQuery.error.message
                : "Could not load conversations."}
            </div>
          ) : (
            <>
              {!normalizedQuery && proactiveConversations.length > 0 && (
                <>
                  <div className="chat-section-label">COMPANION</div>
                  {proactiveConversations.map((ac) => (
                    <button
                      key={ac.id}
                      type="button"
                      className={`mf-conv-row ${selectedAssistantFamilyId === ac.family_id ? "is-active" : ""}`}
                      onClick={() => {
                        setSelectedAssistantFamilyId(ac.family_id);
                        setMobileShowThread(true);
                      }}
                    >
                      <span className="mf-conv-avatar is-ai" aria-hidden="true">
                        <Sparkles size={17} />
                      </span>
                      <span className="mf-conv-copy">
                        <span className="mf-conv-top">
                          <strong>Assistant · {ac.family_name}</strong>
                          <time>{formatSmartTime(ac.last_message_at)}</time>
                        </span>
                        <span className="mf-conv-bottom">
                          <span className="mf-conv-preview">
                            {ac.last_message_preview || "Personal check-ins"}
                          </span>
                          {ac.unread_count > 0 && (
                            <span className="mf-unread-badge">{ac.unread_count}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  ))}
                </>
              )}

              {filteredConversations.length > 0 && (
                <>
                  <div className="chat-section-label">
                    {normalizedQuery ? "CHATS" : "RECENT"}
                  </div>
                  {filteredConversations.map((conv) => (
                    <RealConvItem
                      key={conv.id}
                      conv={conv}
                      currentUserId={user?.id}
                      active={!selectedAssistantFamilyId && conv.id === activeConv?.id}
                      onClick={() => {
                        setSelectedAssistantFamilyId(null);
                        setSelectedConvId(conv.id);
                        setMobileShowThread(true);
                      }}
                    />
                  ))}
                </>
              )}

              {normalizedQuery && matchingContacts.length > 0 && (
                <>
                  <div className="chat-section-label">CONTACTS</div>
                  {matchingContacts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="mf-conv-row"
                      disabled={startDirectFromSearchMutation.isPending}
                      onClick={() => startDirectFromSearchMutation.mutate(c.id)}
                    >
                      <span
                        className="mf-conv-avatar"
                        style={{ background: senderTone(c.id) }}
                        aria-hidden="true"
                      >
                        {getInitials(c.full_name)}
                      </span>
                      <span className="mf-conv-copy">
                        <span className="mf-conv-top">
                          <strong>{c.full_name}</strong>
                          <span className="mf-picker-tap-hint">Message</span>
                        </span>
                        <span className="mf-conv-preview">
                          {c.username ? `@${c.username}` : c.groups.map((g) => g.name).join(", ")}
                        </span>
                      </span>
                    </button>
                  ))}
                </>
              )}

              {filteredConversations.length === 0 &&
                matchingContacts.length === 0 &&
                (normalizedQuery || proactiveConversations.length === 0) && (
                  <div className="mf-empty-panel">
                    <MessageCircle size={26} aria-hidden="true" />
                    <p>
                      {normalizedQuery
                        ? `No chats or contacts match "${searchQuery.trim()}".`
                        : chatFilter === "unread"
                          ? "You're all caught up — no unread chats."
                          : "No conversations yet. Tap + to start chatting."}
                    </p>
                    {!normalizedQuery && chatFilter === "all" && (
                      <button
                        type="button"
                        className="button button-dark"
                        onClick={() => setShowNewModal(true)}
                      >
                        <Plus size={15} /> Start a chat
                      </button>
                    )}
                  </div>
                )}
            </>
          )}
        </div>
      </aside>

      <section className={`chat-thread-pane ${!mobileShowThread ? "chat-pane-hidden-mobile" : ""}`}>
        {selectedAssistantFamilyId && activeAssistantConv ? (
          <>
            <header className="chat-thread-header mf-thread-header">
              <button
                type="button"
                className="icon-button chat-back-mobile"
                aria-label="Back to conversations"
                onClick={() => setMobileShowThread(false)}
              >
                <ArrowLeft size={19} />
              </button>
              <span className="mf-conv-avatar is-ai" aria-hidden="true">
                <Sparkles size={17} />
              </span>
              <div className="chat-thread-title">
                <strong>MyFamily Assistant · {activeAssistantConv.family_name}</strong>
                <span>Personal check-ins</span>
              </div>
              <Link to="/assistant" className="button button-outline chat-catchup-btn">
                Open Studio
              </Link>
            </header>

            <div className="chat-messages-scroll mf-messages-bg">
              {assistantMsgsQuery.isPending ? (
                <MessageListSkeleton rows={4} />
              ) : (assistantMsgsQuery.data ?? []).length === 0 ? (
                <div className="mf-empty-panel">
                  <Sparkles size={26} />
                  <p>Say hello or turn on proactive check-ins in Assistant Preferences.</p>
                </div>
              ) : (
                (assistantMsgsQuery.data ?? []).map((m) => (
                  <div
                    key={m.id}
                    className={`chat-bubble-row ${m.sender_type === "user" ? "chat-bubble-mine" : ""}`}
                  >
                    <div
                      className={`mf-bubble ${m.sender_type === "user" ? "mf-bubble-out" : "mf-bubble-in"}`}
                    >
                      <p className="chat-message-text">{m.content}</p>
                      {m.action_target && (
                        <div style={{ marginTop: 8 }}>
                          <Link
                            to={m.action_target}
                            className="button button-dark"
                            style={{ minHeight: 30, fontSize: 12 }}
                          >
                            Open Experience →
                          </Link>
                        </div>
                      )}
                      {m.sender_type === "user" && selectedAssistantFamilyId && (
                        <div style={{ marginTop: 8 }}>
                          {sharedMsgIds[m.id] ? (
                            <span className="muted-copy" style={{ fontSize: 11 }}>
                              Shared to {sharedMsgIds[m.id]}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="button button-outline"
                              style={{ minHeight: 28, fontSize: 11, padding: "0 10px" }}
                              onClick={async () => {
                                try {
                                  const res = await shareExperienceToGroup(
                                    selectedAssistantFamilyId,
                                    m.content,
                                  );
                                  setSharedMsgIds((prev) => ({
                                    ...prev,
                                    [m.id]: res.conversation_title,
                                  }));
                                  queryClient.invalidateQueries({
                                    queryKey: ["real-conversations"],
                                  });
                                } catch {
                                  setSendError("Could not share to family group.");
                                }
                              }}
                            >
                              Share to Family Group
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              className="chat-composer mf-composer"
              onSubmit={(e) => {
                e.preventDefault();
                if (!assistantReplyDraft.trim() || replyAssistantMutation.isPending) return;
                replyAssistantMutation.mutate({
                  familyId: selectedAssistantFamilyId,
                  content: assistantReplyDraft.trim(),
                });
              }}
            >
              <input
                type="text"
                className="chat-composer-input"
                placeholder="Reply to Assistant..."
                value={assistantReplyDraft}
                onChange={(e) => setAssistantReplyDraft(e.target.value)}
                disabled={replyAssistantMutation.isPending}
              />
              <button
                type="submit"
                className="mf-send-fab"
                aria-label="Reply"
                disabled={replyAssistantMutation.isPending || !assistantReplyDraft.trim()}
              >
                {replyAssistantMutation.isPending ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <Send size={16} />
                )}
              </button>
            </form>
          </>
        ) : !activeConv ? (
          <div className="mf-empty-panel mf-empty-thread">
            <div className="mf-empty-icon">
              <MessageCircle size={30} />
            </div>
            <h3>Your messages</h3>
            <p>Select a conversation on the left or start a new chat with family and friends.</p>
            <button
              type="button"
              className="button button-dark"
              onClick={() => setShowNewModal(true)}
            >
              <Plus size={15} /> New Chat
            </button>
          </div>
        ) : (
          <>
            <header className="chat-thread-header mf-thread-header">
              <button
                type="button"
                className="icon-button chat-back-mobile"
                aria-label="Back to conversations"
                onClick={() => setMobileShowThread(false)}
              >
                <ArrowLeft size={19} />
              </button>
              <span
                className={`mf-conv-avatar ${activeConv.kind === "group" ? "is-group" : ""}`}
                style={
                  activeConv.kind === "direct"
                    ? { background: senderTone(activeConv.id) }
                    : undefined
                }
                aria-hidden="true"
              >
                {activeConv.kind === "group" ? (
                  <UsersRound size={17} />
                ) : (
                  getInitials(activeConv.title)
                )}
              </span>
              <div className="chat-thread-title">
                <strong>{activeConv.title}</strong>
                <span>
                  {typingNames.length > 0
                    ? `${typingNames.join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing...`
                    : activeConv.kind === "group"
                      ? `${activeConv.participants.length} members`
                      : "Direct chat"}
                </span>
              </div>
              <Link
                to={`/catch-up?conv=${encodeURIComponent(activeConv.id)}`}
                className="button button-outline chat-catchup-btn"
              >
                <Sparkles size={14} /> Catch-Up
              </Link>
            </header>

            <div className="mf-lang-bar" role="region" aria-label="Language and accessibility controls">
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ color: "#475569", fontWeight: 600 }}>Language</span>
                <select
                  className="mf-lang-select"
                  aria-label="Conversation translation language"
                  value={activeTargetLanguage}
                  onChange={(e) =>
                    setConvLangOverrides((prev) => ({
                      ...prev,
                      [activeConv.id]: e.target.value,
                    }))
                  }
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className={`mf-lang-toggle ${autoTranslate ? "is-active" : ""}`}
                aria-pressed={autoTranslate}
                onClick={() => setAutoTranslate((prev) => !prev)}
              >
                {autoTranslate ? "Auto-translate: On" : "Auto-translate: Off"}
              </button>

              <button
                type="button"
                className={`mf-lang-toggle ${grandparentMode ? "is-active" : ""}`}
                aria-pressed={grandparentMode}
                onClick={() => {
                  const next = !grandparentMode;
                  setGrandparentMode(next);
                  try {
                    localStorage.setItem("myfamily.grandparentMode", String(next));
                  } catch {
                    // ignore
                  }
                  setPlaybackSpeed(next ? 0.75 : 1);
                }}
              >
                {grandparentMode ? "Easy Read: On (0.75x)" : "Easy Read"}
              </button>
            </div>

            <div className="chat-messages-scroll mf-messages-bg">
              {hasMoreByConv[activeConv.id] && (
                <div className="mf-load-older-wrap">
                  <button
                    type="button"
                    className="mf-load-older-btn"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadEarlier()}
                  >
                    {loadingOlder ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <ChevronUp size={14} />
                    )}
                    Load earlier messages
                  </button>
                </div>
              )}

              {messagesQuery.isPending ? (
                <MessageListSkeleton rows={6} />
              ) : messages.length === 0 ? (
                <div className="mf-empty-panel">
                  <MessageCircle size={26} />
                  <p>No messages yet. Say hello to start the conversation!</p>
                </div>
              ) : (
                messages.map((msg: MessageRecord, idx: number) => {
                  const isMine = msg.sender_id === user?.id;
                  const senderName = msg.sender?.full_name || "Member";
                  const showSenderHeader =
                    !isMine &&
                    activeConv.kind === "group" &&
                    (idx === 0 || messages[idx - 1].sender_id !== msg.sender_id);

                  const msgDate = new Date(msg.created_at);
                  const prevDate = idx > 0 ? new Date(messages[idx - 1].created_at) : null;
                  const showDateSep =
                    !prevDate || msgDate.toDateString() !== prevDate.toDateString();
                  const todayStr = new Date().toDateString();
                  const yest = new Date();
                  yest.setDate(yest.getDate() - 1);
                  const dateLabel =
                    msgDate.toDateString() === todayStr
                      ? "Today"
                      : msgDate.toDateString() === yest.toDateString()
                        ? "Yesterday"
                        : msgDate.toLocaleDateString([], {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          });

                  const reactionEntries = Object.entries(msg.reactions ?? {}).filter(
                    ([, users]) => Array.isArray(users) && users.length > 0,
                  );
                  const isOptimistic = msg.id.startsWith("temp-");

                  return (
                    <div
                      key={msg.id}
                      id={`real-msg-${msg.id}`}
                      className={highlightMsgParam === msg.id ? "chat-msg-highlighted" : undefined}
                    >
                      {showDateSep && (
                        <div className="chat-date-separator" aria-label={dateLabel}>
                          <span>{dateLabel}</span>
                        </div>
                      )}

                      <div className={`mf-bubble-row ${isMine ? "is-mine" : ""}`}>
                        <div className="mf-bubble-group">
                          <div
                            className={`mf-bubble ${isMine ? "mf-bubble-out" : "mf-bubble-in"} ${isOptimistic ? "is-pending" : ""}`}
                          >
                            {showSenderHeader && (
                              <div
                                className="mf-bubble-sender"
                                style={{ color: senderTone(msg.sender_id) }}
                              >
                                {senderName}
                              </div>
                            )}

                            {msg.reply_to && (
                              <button
                                type="button"
                                className="mf-reply-quote"
                                onClick={() => {
                                  const el = document.getElementById(`real-msg-${msg.reply_to!.id}`);
                                  el?.scrollIntoView({ behavior: "smooth", block: "center" });
                                }}
                              >
                                <strong>{msg.reply_to.sender_name}</strong>
                                <span>
                                  {msg.reply_to.content ||
                                    (msg.reply_to.attachment_type
                                      ? `[${msg.reply_to.attachment_type}]`
                                      : "Message")}
                                </span>
                              </button>
                            )}

                            {msg.attachment_type === "image" && msg.attachment_url && (
                              <div className="chat-image-wrap">
                                <img
                                  src={msg.attachment_url}
                                  alt={msg.attachment_name || "Shared image"}
                                />
                              </div>
                            )}

                            {msg.attachment_type === "file" && msg.attachment_name && (
                              <div className="mf-file-chip">{msg.attachment_name}</div>
                            )}

                            {msg.content && <p className="chat-message-text">{msg.content}</p>}

                            <div className="mf-bubble-meta">
                              {msg.content && !isOptimistic && (() => {
                                const detectedMsgLang = detectClientScriptLanguage(msg.content);
                                const needsPrefTranslation = detectedMsgLang !== activeTargetLanguage;
                                const shortTarget = getLanguageShortLabel(activeTargetLanguage);
                                return (
                                  <span className="msg-action-group">
                                    <MessageListenButton
                                      messageId={msg.id}
                                      text={msg.content}
                                      targetLanguage={needsPrefTranslation ? activeTargetLanguage : undefined}
                                      languageCode={needsPrefTranslation ? undefined : activeTargetLanguage}
                                      label={grandparentMode ? (needsPrefTranslation ? `Listen (${shortTarget})` : "Listen") : undefined}
                                      large={grandparentMode}
                                    />
                                    {needsPrefTranslation && (
                                      <MessageListenButton
                                        messageId={`orig-${msg.id}`}
                                        text={msg.content}
                                        languageCode={detectedMsgLang}
                                        useArbitraryText
                                        label={grandparentMode ? "Original" : undefined}
                                        large={grandparentMode}
                                      />
                                    )}
                                    <MessageTranslateControl
                                      messageId={msg.id}
                                      targetLanguage={activeTargetLanguage}
                                      speakingLanguage={activeTargetLanguage}
                                      autoTranslate={autoTranslate}
                                      large={grandparentMode}
                                    />
                                  </span>
                                );
                              })()}
                              <span className="mf-time-status">
                                {new Date(msg.created_at).toLocaleTimeString([], {
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}
                                {isMine &&
                                  (isOptimistic ? (
                                    <Check size={12} className="mf-tick" />
                                  ) : readByOthers.length > 0 && myLastMsg?.id === msg.id ? (
                                    <CheckCheck
                                      size={13}
                                      className="mf-tick is-read"
                                      aria-label={`Read by ${readByOthers.map((r) => r.full_name).join(", ")}`}
                                    />
                                  ) : (
                                    <CheckCheck size={13} className="mf-tick" aria-label="Delivered" />
                                  ))}
                              </span>
                            </div>
                          </div>

                          {!isOptimistic && (
                            <div className={`mf-msg-quick-actions ${isMine ? "is-mine" : ""}`}>
                              <button
                                type="button"
                                className="mf-micro-btn"
                                aria-label="Reply to message"
                                title="Reply"
                                onClick={() => {
                                  setReplyingTo(msg);
                                  composerRef.current?.focus();
                                }}
                              >
                                <Reply size={13} />
                              </button>
                              <button
                                type="button"
                                className="mf-micro-btn"
                                aria-label="React with emoji"
                                title="React"
                                onClick={() =>
                                  setActiveReactionMsgId((curr) =>
                                    curr === msg.id ? null : msg.id,
                                  )
                                }
                              >
                                <Smile size={13} />
                              </button>
                            </div>
                          )}

                          {activeReactionMsgId === msg.id && (
                            <div
                              className={`mf-reaction-tray ${isMine ? "is-mine" : ""}`}
                              role="group"
                              aria-label="Choose a reaction"
                            >
                              {QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  className="mf-reaction-pick"
                                  onClick={() =>
                                    reactionMutation.mutate({
                                      convId: activeConv.id,
                                      messageId: msg.id,
                                      emoji,
                                    })
                                  }
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          )}

                          {reactionEntries.length > 0 && (
                            <div className={`mf-reaction-pills ${isMine ? "is-mine" : ""}`}>
                              {reactionEntries.map(([emoji, users]) => {
                                const mine = Boolean(user?.id && users.includes(user.id));
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    className={`mf-reaction-pill ${mine ? "is-mine" : ""}`}
                                    onClick={() =>
                                      reactionMutation.mutate({
                                        convId: activeConv.id,
                                        messageId: msg.id,
                                        emoji,
                                      })
                                    }
                                  >
                                    <span>{emoji}</span>
                                    <span>{users.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {sendError && (
              <div className="status-banner status-error" role="alert" style={{ margin: "0 12px 6px" }}>
                <span>{sendError}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Dismiss error"
                  onClick={() => setSendError(null)}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {replyingTo && (
              <div className="mf-reply-bar">
                <Reply size={14} aria-hidden="true" />
                <div className="mf-reply-bar-copy">
                  <strong>Replying to {replyingTo.sender?.full_name || "Member"}</strong>
                  <span>{replyingTo.content || "Attachment"}</span>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Cancel reply"
                  onClick={() => setReplyingTo(null)}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {pendingAttachment && (
              <div className="chat-pending-attachment">
                {pendingAttachment.type === "image" && (
                  <img src={pendingAttachment.url} alt={pendingAttachment.name} />
                )}
                <span>{pendingAttachment.name}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Remove attachment"
                  onClick={() => setPendingAttachment(null)}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {transcribedBanner && (
              <div className="chat-pending-attachment">
                <span>
                  Voice transcribed
                  {transcribedBanner.language ? ` (${transcribedBanner.language})` : ""} — edit
                  before sending.
                </span>
                <button
                  type="button"
                  className="button button-outline retry-btn"
                  onClick={handleDiscardTranscription}
                >
                  Discard
                </button>
              </div>
            )}

            <form className="chat-composer mf-composer" onSubmit={handleSendSubmit}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.doc,.docx"
                className="sr-only"
                onChange={handleFileSelect}
              />
              <button
                type="button"
                className="icon-button"
                title="Attach image or file"
                aria-label="Attach image or file"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={18} />
              </button>

              <input
                ref={composerRef}
                type="text"
                className="chat-composer-input"
                placeholder={`Message ${activeConv.title}...`}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (e.target.value.trim()) broadcastTyping();
                }}
              />

              <VoiceMicRecorder
                preferredLanguage={activeTargetLanguage}
                large={grandparentMode}
                onTranscribed={handleTranscribed}
              />

              <button
                type="submit"
                className="mf-send-fab"
                aria-label="Send"
                disabled={!draft.trim() && !pendingAttachment}
              >
                <Send size={16} />
              </button>
            </form>
          </>
        )}
      </section>

      {showNewModal && (
        <NewChatPickerModal
          onClose={() => setShowNewModal(false)}
          onOpenedConversation={async (created) => {
            setShowNewModal(false);
            await queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
            setSelectedAssistantFamilyId(null);
            setSelectedConvId(created.id);
            setMobileShowThread(true);
          }}
        />
      )}
    </div>
  );
}

function RealConvItem({
  conv,
  currentUserId,
  active,
  onClick,
}: {
  conv: ConversationRecord;
  currentUserId?: string;
  active: boolean;
  onClick: () => void;
}) {
  const last = conv.last_message as (MessageRecord & { sender_name?: string }) | null | undefined;
  let preview = `${conv.participants.length} members`;
  if (last) {
    const content = last.content || (last.attachment_type ? `Sent ${last.attachment_type}` : "");
    if (conv.kind === "group" && last.sender_id !== currentUserId && last.sender_name) {
      preview = `${last.sender_name.split(" ")[0]}: ${content}`;
    } else if (last.sender_id === currentUserId) {
      preview = `You: ${content}`;
    } else {
      preview = content;
    }
  }

  return (
    <button
      type="button"
      className={`mf-conv-row ${active ? "is-active" : ""}`}
      onClick={onClick}
    >
      <span
        className={`mf-conv-avatar ${conv.kind === "group" ? "is-group" : ""}`}
        style={conv.kind === "direct" ? { background: senderTone(conv.id) } : undefined}
        aria-hidden="true"
      >
        {conv.kind === "group" ? <UsersRound size={17} /> : getInitials(conv.title)}
      </span>
      <span className="mf-conv-copy">
        <span className="mf-conv-top">
          <strong>{conv.title}</strong>
          <time className={conv.unread_count > 0 ? "is-unread" : ""}>
            {formatSmartTime(last?.created_at ?? conv.updated_at)}
          </time>
        </span>
        <span className="mf-conv-bottom">
          <span className="mf-conv-preview">{preview}</span>
          {conv.unread_count > 0 && (
            <span className="mf-unread-badge">{conv.unread_count > 99 ? "99+" : conv.unread_count}</span>
          )}
        </span>
      </span>
    </button>
  );
}
