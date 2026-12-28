import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCheck,
  Heart,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  Send,
  Sparkles,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { MessageListenButton } from "../components/MessageListenButton";
import { MessageTranslateControl } from "../components/MessageTranslateButton";
import { VoiceMicRecorder } from "../components/VoiceMicRecorder";
import { useAuth } from "../context/AuthContext";
import {
  createConversation,
  getMyProfile,
  getProactiveConversationMessages,
  listConversationMessages,
  listFamilies,
  listFamilyMembers,
  listMyConversations,
  listProactiveConversations,
  lookupUserById,
  markConversationRead,
  replyToProactiveConversation,
  sendConversationMessage,
  shareExperienceToGroup,
} from "../lib/api";
import type { AssistantConversationSummary, ConversationRecord, MessageRecord, UserLookupResult } from "../lib/api";
import { supabase } from "../lib/supabase";

export function RealChatPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialConvParam = searchParams.get("conv");
  const initialAssistantParam = searchParams.get("assistant");
  const highlightMsgParam = searchParams.get("msg");

  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConvParam);
  const [selectedAssistantFamilyId, setSelectedAssistantFamilyId] = useState<string | null>(initialAssistantParam);
  const [assistantReplyDraft, setAssistantReplyDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [pendingAttachment, setPendingAttachment] = useState<{
    url: string;
    type: "image" | "file";
    name: string;
  } | null>(null);
  const [transcribedBanner, setTranscribedBanner] = useState<{
    language?: string | null;
    previousDraft: string;
  } | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(Boolean(initialConvParam || initialAssistantParam));
  const [showNewModal, setShowNewModal] = useState(false);
  const [newConvKind, setNewConvKind] = useState<"direct" | "group">("direct");
  const [newGroupTitle, setNewGroupTitle] = useState("");
  const [selectedPeerId, setSelectedPeerId] = useState("");
  const [chatFilter, setChatFilter] = useState<"all" | "unread" | "group" | "direct">("all");
  const [lookupInput, setLookupInput] = useState("");
  const [lookupResult, setLookupResult] = useState<UserLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [sharedMsgIds, setSharedMsgIds] = useState<Record<string, string>>({});
  const [selectedFamilyForGroup, setSelectedFamilyForGroup] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ["real-conversations"],
    queryFn: listMyConversations,
  });

  const proactiveConvsQuery = useQuery({
    queryKey: ["proactive-conversations"],
    queryFn: listProactiveConversations,
  });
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
      await queryClient.invalidateQueries({ queryKey: ["proactive-messages", selectedAssistantFamilyId] });
      await queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] });
    },
  });

  useEffect(() => {
    if (!supabase || !user?.id) return;
    const ch = supabase
      .channel(`assistant-dm-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "assistant_conversations", filter: `user_id=eq.${user.id}` },
        () => queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] }),
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "assistant_messages", filter: `user_id=eq.${user.id}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["proactive-conversations"] });
          if (selectedAssistantFamilyId) {
            queryClient.invalidateQueries({ queryKey: ["proactive-messages", selectedAssistantFamilyId] });
          }
        },
      )
      .subscribe();
    return () => {
      supabase?.removeChannel(ch);
    };
  }, [user?.id, selectedAssistantFamilyId, queryClient]);

  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });
  const preferredLanguage = profileQuery.data?.preferred_language || "en-IN";

  const conversations = conversationsQuery.data ?? [];
  const activeConv: ConversationRecord | null =
    conversations.find((c) => c.id === selectedConvId) ?? conversations[0] ?? null;

  useEffect(() => {
    if (initialConvParam && conversations.some((c) => c.id === initialConvParam)) {
      setSelectedConvId(initialConvParam);
      setMobileShowThread(true);
    }
  }, [initialConvParam, conversations]);

  const messagesQuery = useQuery({
    queryKey: ["real-messages", activeConv?.id],
    queryFn: () => listConversationMessages(activeConv!.id),
    enabled: Boolean(activeConv?.id),
  });

  const messages = messagesQuery.data ?? [];

  // Mark conversation as read when opened or when new messages arrive while viewing
  useEffect(() => {
    if (!activeConv?.id || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (activeConv.unread_count > 0 || latest.sender_id !== user?.id) {
      markConversationRead(activeConv.id, latest.id)
        .then(() => {
          queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
        })
        .catch(() => {
          // ignore transient read-receipt error
        });
    }
  }, [activeConv?.id, activeConv?.unread_count, messages.length, user?.id, queryClient]);

  // Supabase Realtime subscription for incoming messages & read receipts
  useEffect(() => {
    if (!supabase || !activeConv?.id) return;

    const channel = supabase
      .channel(`conv-live-${activeConv.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${activeConv.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["real-messages", activeConv.id] });
          queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "conversation_participants",
          filter: `conversation_id=eq.${activeConv.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [activeConv?.id, queryClient]);

  useEffect(() => {
    if (highlightMsgParam) {
      const el = document.getElementById(`real-msg-${highlightMsgParam}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeConv?.id, messages.length, highlightMsgParam]);

  const sendMutation = useMutation({
    mutationFn: () =>
      sendConversationMessage(activeConv!.id, {
        content: draft.trim(),
        attachment_url: pendingAttachment?.url ?? null,
        attachment_type: pendingAttachment?.type ?? null,
        attachment_name: pendingAttachment?.name ?? null,
      }),
    onSuccess: async () => {
      setDraft("");
      setPendingAttachment(null);
      setTranscribedBanner(null);
      await queryClient.invalidateQueries({ queryKey: ["real-messages", activeConv?.id] });
      await queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
    },
  });

  const firstFamilyId = (familiesQuery.data ?? [])[0]?.id ?? "";
  const membersForNewQuery = useQuery({
    queryKey: ["family-members", selectedFamilyForGroup || firstFamilyId],
    queryFn: () => listFamilyMembers(selectedFamilyForGroup || firstFamilyId),
    enabled: showNewModal && Boolean(selectedFamilyForGroup || firstFamilyId),
  });

  const createConvMutation = useMutation({
    mutationFn: async () => {
      if (newConvKind === "direct") {
        return createConversation({
          kind: "direct",
          participant_ids: [selectedPeerId],
        });
      }
      const famId = selectedFamilyForGroup || firstFamilyId;
      const memberIds = (membersForNewQuery.data ?? []).map((m) => m.user_id);
      return createConversation({
        kind: "group",
        title: newGroupTitle.trim(),
        family_id: famId || null,
        participant_ids: memberIds,
      });
    },
    onSuccess: async (created) => {
      setShowNewModal(false);
      setNewGroupTitle("");
      setSelectedPeerId("");
      await queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
      setSelectedConvId(created.id);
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
    sendMutation.mutate();
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleMessages = normalizedQuery
    ? messages.filter(
        (m) =>
          m.content.toLowerCase().includes(normalizedQuery) ||
          (m.sender?.full_name ?? "").toLowerCase().includes(normalizedQuery),
      )
    : messages;

  const filteredConversations = conversations.filter((c) => {
    if (chatFilter === "unread") return c.unread_count > 0;
    if (chatFilter === "group") return c.kind === "group";
    if (chatFilter === "direct") return c.kind === "direct";
    return true;
  });
  const groupConversations = filteredConversations.filter((c) => c.kind === "group");
  const directConversations = filteredConversations.filter((c) => c.kind === "direct");

  async function handleLookupUser() {
    const trimmed = lookupInput.trim();
    if (!trimmed) {
      setLookupError("Please enter a MyFamily User ID or username.");
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await lookupUserById(trimmed);
      setLookupResult(res);
      if (!res.is_self) {
        setSelectedPeerId(res.id);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Could not find user.");
    } finally {
      setLookupLoading(false);
    }
  }

  // Compute real read receipts for the latest message sent by current user
  const myLastMsg = [...messages].reverse().find((m) => m.sender_id === user?.id);
  const readByOthers =
    myLastMsg && activeConv
      ? activeConv.participants.filter(
          (p) => p.user_id !== user?.id && p.last_read_at >= myLastMsg.created_at,
        )
      : [];

  return (
    <div className="chat-workspace">
      <aside className={`chat-sidebar-pane ${mobileShowThread ? "chat-pane-hidden-mobile" : ""}`}>
        <div className="chat-sidebar-head">
          <div>
            <h2>Messages</h2>
            <small>Simple, private family &amp; direct chats</small>
          </div>
          <button
            type="button"
            className="button button-dark"
            style={{ minHeight: 34, padding: "0 12px", fontSize: 11.5 }}
            aria-label="New chat"
            onClick={() => {
              setLookupInput("");
              setLookupResult(null);
              setLookupError(null);
              setShowNewModal(true);
            }}
          >
            <Plus size={15} /> New Chat
          </button>
        </div>

        <div className="chat-filter-pills" role="tablist" aria-label="Filter conversations">
          {(["all", "unread", "group", "direct"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={chatFilter === tab}
              className={`question-chip ${chatFilter === tab ? "discovery-chip-active" : ""}`}
              onClick={() => setChatFilter(tab)}
            >
              {tab === "all" ? "All" : tab === "unread" ? "Unread" : tab === "group" ? "Groups" : "Direct"}
            </button>
          ))}
        </div>

        <div className="chat-search-box">
          <Search size={15} />
          <input
            type="search"
            placeholder="Search messages..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search messages"
          />
          {searchQuery && (
            <button type="button" className="chat-search-clear" onClick={() => setSearchQuery("")}>
              <X size={13} />
            </button>
          )}
        </div>

        <div className="chat-list-scroll">
          {conversationsQuery.isPending ? (
            <div className="status-banner status-info" style={{ margin: 10 }}>
              <Loader2 size={14} className="spin" /> Loading chats...
            </div>
          ) : conversationsQuery.isError ? (
            <div className="status-banner status-error" style={{ margin: 10 }}>
              {conversationsQuery.error instanceof Error
                ? conversationsQuery.error.message
                : "Could not load conversations."}
            </div>
          ) : conversations.length === 0 && proactiveConversations.length === 0 ? (
            <div className="chat-empty-state" style={{ padding: 24 }}>
              <MessageCircle size={22} />
              <p>No conversations yet. Start a group or direct message.</p>
            </div>
          ) : (
            <>
              {proactiveConversations.length > 0 && (
                <>
                  <div className="chat-section-label">MYFAMILY COMPANION</div>
                  {proactiveConversations.map((ac) => (
                    <button
                      key={ac.id}
                      type="button"
                      className={`conversation-item ${selectedAssistantFamilyId === ac.family_id ? "conversation-active" : ""}`}
                      onClick={() => {
                        setSelectedAssistantFamilyId(ac.family_id);
                        setMobileShowThread(true);
                      }}
                    >
                      <div className="conversation-icon conversation-family">
                        <Sparkles size={16} />
                      </div>
                      <div className="conversation-copy">
                        <div className="conversation-top">
                          <strong>MyFamily Assistant · {ac.family_name}</strong>
                          {ac.unread_count > 0 && <span className="unread-pill">{ac.unread_count}</span>}
                        </div>
                        <span>{ac.last_message_preview || "Proactive companion check-ins"}</span>
                      </div>
                    </button>
                  ))}
                </>
              )}

              <div className="chat-section-label">GROUP CHATS</div>
              {groupConversations.map((conv) => (
                <RealConvItem
                  key={conv.id}
                  conv={conv}
                  active={!selectedAssistantFamilyId && conv.id === activeConv?.id}
                  onClick={() => {
                    setSelectedAssistantFamilyId(null);
                    setSelectedConvId(conv.id);
                    setMobileShowThread(true);
                  }}
                />
              ))}

              <div className="chat-section-label">DIRECT MESSAGES</div>
              {directConversations.map((conv) => (
                <RealConvItem
                  key={conv.id}
                  conv={conv}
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
        </div>
      </aside>

      <section className={`chat-thread-pane ${!mobileShowThread ? "chat-pane-hidden-mobile" : ""}`}>
        {selectedAssistantFamilyId && activeAssistantConv ? (
          <>
            <header className="chat-thread-header">
              <button
                type="button"
                className="icon-button chat-back-mobile"
                aria-label="Back to conversations"
                onClick={() => setMobileShowThread(false)}
              >
                <ArrowLeft size={18} />
              </button>
              <div className="conversation-icon conversation-family">
                <Sparkles size={18} />
              </div>
              <div className="chat-thread-title">
                <strong>MyFamily Assistant · {activeAssistantConv.family_name}</strong>
                <span>Proactive AI Companion · Direct conversation</span>
              </div>
              <Link to="/assistant" className="button button-outline chat-catchup-btn">
                Open Studio
              </Link>
            </header>

            <div className="chat-messages-scroll">
              {assistantMsgsQuery.isPending ? (
                <div className="status-banner status-info">
                  <Loader2 size={14} className="spin" /> Loading assistant messages...
                </div>
              ) : (assistantMsgsQuery.data ?? []).length === 0 ? (
                <div className="chat-empty-state">
                  <Sparkles size={24} />
                  <p>No proactive messages yet. Say hello or enable proactive check-ins in Assistant Preferences!</p>
                </div>
              ) : (
                (assistantMsgsQuery.data ?? []).map((m) => (
                  <div
                    key={m.id}
                    className={`message-bubble-row ${m.sender_type === "user" ? "message-mine" : "message-theirs"}`}
                  >
                    <div className="message-bubble">
                      <div className="message-meta">
                        <strong>{m.sender_name}</strong>
                        <small>{m.delivery_status}</small>
                      </div>
                      <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{m.content}</p>
                      {m.action_target && (
                        <div style={{ marginTop: 8 }}>
                          <Link to={m.action_target} className="button button-dark" style={{ minHeight: 30, fontSize: 11.5 }}>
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
                                  const res = await shareExperienceToGroup(selectedAssistantFamilyId, m.content);
                                  setSharedMsgIds((prev) => ({ ...prev, [m.id]: res.conversation_title }));
                                  queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
                                } catch {
                                  // ignore transient error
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
              className="chat-composer"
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
                placeholder="Reply to MyFamily Assistant (e.g. Yes, Another one, Not today)..."
                value={assistantReplyDraft}
                onChange={(e) => setAssistantReplyDraft(e.target.value)}
                disabled={replyAssistantMutation.isPending}
              />
              <button
                type="submit"
                className="button button-dark chat-send-btn"
                disabled={replyAssistantMutation.isPending || !assistantReplyDraft.trim()}
              >
                {replyAssistantMutation.isPending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                <span>Reply</span>
              </button>
            </form>
          </>
        ) : !activeConv ? (
          <div className="chat-empty-state">
            <MessageCircle size={28} />
            <p>Select a conversation or start a new chat.</p>
          </div>
        ) : (
          <>
            <header className="chat-thread-header">
              <button
                type="button"
                className="icon-button chat-back-mobile"
                aria-label="Back to conversations"
                onClick={() => setMobileShowThread(false)}
              >
                <ArrowLeft size={18} />
              </button>
              <div className={`conversation-icon ${activeConv.kind === "group" ? "conversation-family" : "conversation-parents"}`}>
                {activeConv.kind === "group" ? <UsersRound size={18} /> : <Heart size={17} />}
              </div>
              <div className="chat-thread-title">
                <strong>{activeConv.title}</strong>
                <span>
                  {activeConv.participants.length} participants · Live sync
                </span>
              </div>
              <Link
                to={`/catch-up?conv=${encodeURIComponent(activeConv.id)}`}
                className="button button-outline chat-catchup-btn"
              >
                <Sparkles size={14} /> Catch-Up AI
              </Link>
            </header>

            <div className="chat-messages-scroll">
              {messagesQuery.isPending ? (
                <div className="status-banner status-info">
                  <Loader2 size={15} className="spin" /> Loading messages...
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="chat-empty-state">
                  <MessageCircle size={24} />
                  <p>No messages yet. Say hello!</p>
                </div>
              ) : (
                visibleMessages.map((msg: MessageRecord, idx: number) => {
                  const isMine = msg.sender_id === user?.id;
                  const senderName = msg.sender?.full_name || "Member";
                  const initials = senderName
                    .split(" ")
                    .map((p) => p[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase();

                  const msgDate = new Date(msg.created_at);
                  const prevDate = idx > 0 ? new Date(visibleMessages[idx - 1].created_at) : null;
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
                        : msgDate.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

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
                      <div className={`chat-bubble-row ${isMine ? "chat-bubble-mine" : ""}`}>
                        {!isMine && (
                          <span className="avatar avatar-green" title={senderName}>
                            {initials}
                          </span>
                        )}
                        <div className={`chat-bubble ${isMine ? "chat-bubble-out" : "chat-bubble-in"}`}>
                          {!isMine && <div className="chat-sender-name">{senderName}</div>}

                          {msg.attachment_type === "image" && msg.attachment_url && (
                            <div className="chat-image-wrap">
                              <img src={msg.attachment_url} alt={msg.attachment_name || "Shared image"} />
                            </div>
                          )}

                          {msg.attachment_type === "file" && msg.attachment_name && (
                            <div className="muted-copy" style={{ marginBottom: 4 }}>
                              Attachment: {msg.attachment_name}
                            </div>
                          )}

                          {msg.content && <p className="chat-message-text">{msg.content}</p>}

                          <div className="chat-bubble-footer">
                            {msg.content && (
                              <div className="msg-action-group">
                                <MessageListenButton messageId={msg.id} text={msg.content} />
                                <MessageTranslateControl
                                  messageId={msg.id}
                                  targetLanguage={preferredLanguage}
                                />
                              </div>
                            )}
                            <div className="chat-message-time">
                            {new Date(msg.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {isMine && myLastMsg?.id === msg.id && (
                              <span
                                className="read-receipt-inline"
                                title={
                                  readByOthers.length > 0
                                    ? `Read by ${readByOthers.map((r) => r.full_name).join(", ")}`
                                    : "Delivered"
                                }
                              >
                                <CheckCheck size={12} />
                                {readByOthers.length > 0
                                  ? ` Read by ${readByOthers.length}`
                                  : " Sent"}
                              </span>
                            )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {pendingAttachment && (
              <div className="chat-pending-attachment">
                {pendingAttachment.type === "image" && (
                  <img src={pendingAttachment.url} alt={pendingAttachment.name} />
                )}
                <span>{pendingAttachment.name}</span>
                <button
                  type="button"
                  className="icon-button"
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
                  below before sending.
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

            <form className="chat-composer" onSubmit={handleSendSubmit}>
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
                type="text"
                className="chat-composer-input"
                placeholder={`Message ${activeConv.title}...`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={sendMutation.isPending}
              />

              <VoiceMicRecorder
                disabled={sendMutation.isPending}
                onTranscribed={handleTranscribed}
              />

              <button
                type="submit"
                className="button button-dark chat-send-btn"
                disabled={sendMutation.isPending || (!draft.trim() && !pendingAttachment)}
              >
                {sendMutation.isPending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                <span>Send</span>
              </button>
            </form>
          </>
        )}
      </section>

      {showNewModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="New conversation">
          <div className="panel modal-card">
            <div className="panel-heading">
              <div><h3>Start a conversation</h3></div>
              <button type="button" className="icon-button" onClick={() => setShowNewModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="auth-form" style={{ marginTop: 12 }}>
              <label className="field">
                <span>Type</span>
                <select
                  value={newConvKind}
                  onChange={(e) => setNewConvKind(e.target.value as "direct" | "group")}
                >
                  <option value="direct">Direct Message (1:1)</option>
                  <option value="group">Group Chat</option>
                </select>
              </label>

              <label className="field">
                <span>From space</span>
                <select
                  value={selectedFamilyForGroup || firstFamilyId}
                  onChange={(e) => setSelectedFamilyForGroup(e.target.value)}
                >
                  {(familiesQuery.data ?? []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.kind ?? "family"})
                    </option>
                  ))}
                </select>
              </label>

              {newConvKind === "direct" ? (
                <>
                  <div className="field">
                    <span>Find person by MyFamily User ID or username</span>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        type="text"
                        aria-label="Search by User ID"
                        placeholder="Paste User ID or @username..."
                        value={lookupInput}
                        onChange={(e) => setLookupInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={lookupLoading}
                        onClick={handleLookupUser}
                      >
                        {lookupLoading ? <Loader2 size={14} className="spin" /> : "Find"}
                      </button>
                    </div>
                  </div>

                  {lookupError && (
                    <div className="status-banner status-error" role="alert">
                      {lookupError}
                    </div>
                  )}

                  {lookupResult && (
                    <div className="member-card-row" style={{ marginTop: 4 }}>
                      <div className="member-card-copy">
                        <strong>{lookupResult.full_name}</strong>
                        <span>
                          {lookupResult.username ? `@${lookupResult.username}` : lookupResult.id}
                          {lookupResult.is_self ? " (This is your account)" : ""}
                        </span>
                      </div>
                      {!lookupResult.is_self && (
                        <button
                          type="button"
                          className="button button-dark"
                          disabled={createConvMutation.isPending}
                          onClick={() => createConvMutation.mutate()}
                        >
                          Open Chat
                        </button>
                      )}
                    </div>
                  )}

                  <label className="field">
                    <span>Or pick a group member</span>
                    <select
                      value={selectedPeerId}
                      onChange={(e) => setSelectedPeerId(e.target.value)}
                    >
                      <option value="">Choose a person...</option>
                      {(membersForNewQuery.data ?? [])
                        .filter((m) => m.user_id !== user?.id)
                        .map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.full_name}
                          </option>
                        ))}
                    </select>
                  </label>
                </>
              ) : (
                <label className="field">
                  <span>Group chat name</span>
                  <input
                    type="text"
                    placeholder="e.g. Weekend Trip Planning"
                    value={newGroupTitle}
                    onChange={(e) => setNewGroupTitle(e.target.value)}
                  />
                </label>
              )}

              <button
                type="button"
                className="button button-dark"
                disabled={
                  createConvMutation.isPending ||
                  (newConvKind === "direct" ? !selectedPeerId : !newGroupTitle.trim())
                }
                onClick={() => createConvMutation.mutate()}
              >
                {createConvMutation.isPending ? <Loader2 size={15} className="spin" /> : <Users size={15} />}
                Start chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RealConvItem({
  conv,
  active,
  onClick,
}: {
  conv: ConversationRecord;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`chat-list-item ${active ? "chat-list-item-active" : ""}`}
      onClick={onClick}
    >
      <div className={`conversation-icon ${conv.kind === "group" ? "conversation-family" : "conversation-parents"}`}>
        {conv.kind === "group" ? <UsersRound size={17} /> : <Heart size={16} />}
      </div>
      <div className="chat-list-copy">
        <div className="chat-list-top">
          <strong>{conv.title}</strong>
          {conv.unread_count > 0 && <span className="chat-unread-pill">{conv.unread_count}</span>}
        </div>
        <span>{conv.last_message?.content || `${conv.participants.length} participants`}</span>
      </div>
    </button>
  );
}
