import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Bot,
  CalendarPlus,
  Check,
  Clock,
  Gamepad2,
  Loader2,
  Megaphone,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CompanionOrb } from "../components/CompanionOrb";
import type { CompanionState } from "../components/CompanionOrb";
import { VoiceMicRecorder } from "../components/VoiceMicRecorder";
import { MessageListenButton } from "../components/MessageListenButton";
import { useAuth } from "../context/AuthContext";
import { AssistantPreferencesDrawer } from "../features/assistant/AssistantPreferencesDrawer";
import { AudiencePickerCard } from "../features/assistant/AudiencePickerCard";
import { PageSkeleton } from "../components/Skeleton";
import { FamilyMessageComposer } from "../features/assistant/FamilyMessageComposer";
import { StoryLibraryPanel } from "../features/assistant/StoryLibraryPanel";
import {
  askFamilyAssistant,
  getMyProfile,
  completeFamilyTask,
  createFamilyActivity,
  createFamilyTask,
  executeAssistantProposal,
  getProactiveConversationMessages,
  getProactiveSuggestion,
  listFamilies,
  listFamilyMembers,
  listProactiveConversations,
  pauseProactiveCompanion,
  sendProactiveFeedback,
  startNewAssistantSession,
} from "../lib/api";
import type {
  ActivityProposal,
  ActivityRecord,
  AssistantChatResult,
  AssistantDirectMessage,
  AssistantExecuteResult,
  AssistantFinding,
  AssistantHistoryTurn,
  ProactiveSuggestionItem,
  TaskPriority,
  TaskProposal,
  TaskRecord,
} from "../lib/api";
import { useUiStore } from "../uiStore";

const SUGGESTED_QUESTIONS = [
  "What are our latest family plans?",
  "Propose a best task.",
  "Create a fun group game for us.",
  "Tell us a fun collaborative story.",
  "Suggest something fun for our group.",
  "Catch me up on recent chats.",
];

const FINDING_LABELS: Record<AssistantFinding["kind"], string> = {
  decision: "Confirmed Decision",
  suggestion: "Suggestion",
  commitment: "Commitment",
  unresolved: "Unresolved",
  deadline: "Deadline",
  recommendation: "Recommendation",
};

function sanitizeAssistantText(text: string): string {
  return text
    .replace(/<\s*svg\b[^>]*>[\s\S]*?<\s*\/\s*svg\s*>/gi, "")
    .replace(/&lt;\s*svg\b[\s\S]*?&lt;\s*\/\s*svg\s*&gt;/gi, "")
    .replace(/<\/?(?:svg|path|circle|rect|line|polygon|polyline|g)\b[^>]*>/gi, "")
    .trim();
}

function formatActivityProposalDescription(proposal: ActivityProposal): string {
  const sections: string[] = [];
  if (proposal.description?.trim()) {
    sections.push(proposal.description.trim());
  }
  const metaParts: string[] = [];
  if (proposal.duration_minutes) metaParts.push(`Duration: ${proposal.duration_minutes} min`);
  if (proposal.participant_count) metaParts.push(`Participants: ${proposal.participant_count}`);
  if (proposal.difficulty) metaParts.push(`Difficulty: ${proposal.difficulty}`);
  if (proposal.participation_mode) metaParts.push(`Mode: ${proposal.participation_mode.replace("_", "-")}`);
  if (metaParts.length > 0) sections.push(metaParts.join(" | "));
  if (proposal.materials && proposal.materials.length > 0) {
    sections.push(`Materials: ${proposal.materials.join(", ")}`);
  }
  if (proposal.instructions && proposal.instructions.length > 0) {
    sections.push(`Instructions:\n${proposal.instructions.map((s, i) => `${i + 1}. ${s}`).join("\n")}`);
  }
  if (proposal.rules && proposal.rules.length > 0) {
    sections.push(`Rules:\n${proposal.rules.map((r) => `- ${r}`).join("\n")}`);
  }
  if (proposal.reason?.trim()) {
    sections.push(`Why this suits your group: ${proposal.reason.trim()}`);
  }
  return sections.join("\n\n").slice(0, 4000);
}

type AssistantTurn = {
  id: string;
  question: string;
  result?: AssistantChatResult;
  error?: string;
  createdActivity?: ActivityRecord;
  proposalDismissed?: boolean;
  confirmedTasks?: Record<number, TaskRecord>;
  dismissedTasks?: Record<number, boolean>;
  executedProposal?: AssistantExecuteResult;
  executionError?: string;
  gameDismissed?: boolean;
  storyDismissed?: boolean;
};

function hydrateTurnsFromMessages(
  messages: AssistantDirectMessage[],
  familyId: string,
  familyName: string,
): AssistantTurn[] {
  const hydrated: AssistantTurn[] = [];
  let pendingUser: AssistantDirectMessage | null = null;
  for (const m of messages) {
    if (m.sender_type === "user") {
      pendingUser = m;
    } else {
      const meta = (m.metadata_json ?? {}) as Record<string, unknown>;
      const result: AssistantChatResult = {
        family_id: (meta.family_id as string) || familyId,
        family_name: (meta.family_name as string) || familyName,
        question: pendingUser?.content ?? "Proactive companion check-in",
        reply: m.content,
        found_in_family_data: meta.found_in_family_data !== false,
        source_message_ids: (meta.source_message_ids as string[]) ?? [],
        sources: (meta.sources as AssistantChatResult["sources"]) ?? [],
        findings: (meta.findings as AssistantChatResult["findings"]) ?? [],
        proposal_id: m.proposal_id ?? null,
        game_proposal: (meta.game_proposal as AssistantChatResult["game_proposal"]) ?? null,
        activity_proposal: (meta.activity_proposal as AssistantChatResult["activity_proposal"]) ?? null,
        story_proposal: (meta.story_proposal as AssistantChatResult["story_proposal"]) ?? null,
        task_proposal: (meta.task_proposal as AssistantChatResult["task_proposal"]) ?? null,
        recommended_tasks: (meta.recommended_tasks as AssistantChatResult["recommended_tasks"]) ?? [],
        suggested_followups: (meta.suggested_followups as string[]) ?? [],
        intent: (meta.intent as string) ?? undefined,
        experience_type: m.experience_type ?? undefined,
        execution_status: (meta.execution_status as string) ?? undefined,
        navigation_target: m.action_target ?? null,
        model_used: (meta.model_used as string) ?? undefined,
      };
      hydrated.push({
        id: m.id,
        question: pendingUser?.content ?? (m.trigger_type ? "Companion Check-In" : "Assistant"),
        result,
      });
      pendingUser = null;
    }
  }
  return hydrated;
}

function updateTurnById(
  prev: Record<string, AssistantTurn[]>,
  turnId: string,
  updater: (t: AssistantTurn) => AssistantTurn,
): Record<string, AssistantTurn[]> {
  let changed = false;
  const next: Record<string, AssistantTurn[]> = {};
  for (const [k, list] of Object.entries(prev)) {
    if (list.some((t) => t.id === turnId)) {
      changed = true;
      next[k] = list.map((t) => (t.id === turnId ? updater(t) : t));
    } else {
      next[k] = list;
    }
  }
  return changed ? next : prev;
}

export function FamilyAssistantPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);
  const setActiveFamilyId = useUiStore((s) => s.setActiveFamilyId);

  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });
  const preferredLanguage = profileQuery.data?.preferred_language ?? "en-IN";

  const families = familiesQuery.data ?? [];
  const selectedFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;
  const [sessionAudienceId, setSessionAudienceId] = useState<string | null>(null);
  const [pendingAudienceInvites, setPendingAudienceInvites] = useState<string[] | null>(null);
  const sessionAudience = sessionAudienceId ? families.find((f) => f.id === sessionAudienceId) ?? null : null;

  const membersQuery = useQuery({
    queryKey: ["family-members", selectedFamily?.id],
    queryFn: () => listFamilyMembers(selectedFamily!.id),
    enabled: Boolean(selectedFamily?.id),
  });

  const proactiveQuery = useQuery({
    queryKey: ["proactive-suggestion", selectedFamily?.id],
    queryFn: () => getProactiveSuggestion(selectedFamily!.id),
    enabled: Boolean(selectedFamily?.id),
    retry: false,
  });

  const assistantHistoryQuery = useQuery({
    queryKey: ["assistant-persisted-history", selectedFamily?.id],
    queryFn: () => getProactiveConversationMessages(selectedFamily!.id, true),
    enabled: Boolean(selectedFamily?.id),
    retry: false,
  });

  const [questionInput, setQuestionInput] = useState("");
  const [messageInstruction, setMessageInstruction] = useState<string | null>(null);
  const [turnsByFamily, setTurnsByFamily] = useState<Record<string, AssistantTurn[]>>({});
  const hiddenHistoryIds = useRef<Record<string, Set<string>>>({});

  useEffect(() => {
    if (!selectedFamily || !assistantHistoryQuery.data) return;
    const hydrated = hydrateTurnsFromMessages(
      assistantHistoryQuery.data,
      selectedFamily.id,
      selectedFamily.name,
    ).filter((turn) => !hiddenHistoryIds.current[selectedFamily.id]?.has(turn.id));
    if (hydrated.length === 0) return;
    setTurnsByFamily((prev) => {
      const existing = prev[selectedFamily.id] ?? [];
      if (existing.length > hydrated.length) return prev;
      return { ...prev, [selectedFamily.id]: hydrated };
    });
  }, [selectedFamily?.id, selectedFamily?.name, assistantHistoryQuery.data]);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [editingTaskKey, setEditingTaskKey] = useState<string | null>(null);
  const [taskDrafts, setTaskDrafts] = useState<Record<string, { title: string; priority: TaskPriority }>>({});
  const [editingActivityTurnId, setEditingActivityTurnId] = useState<string | null>(null);
  const [activityDrafts, setActivityDrafts] = useState<Record<string, { title: string; activity_date: string; location: string }>>({});
  const [gameInviteSelections, setGameInviteSelections] = useState<Record<string, string[]>>({});
  const [showPrefs, setShowPrefs] = useState(false);
  const location = useLocation();
  const [showStories, setShowStories] = useState(Boolean((location.state as { openStories?: boolean } | null)?.openStories));
  const [dismissedProactiveKey, setDismissedProactiveKey] = useState<string | null>(null);
  const [newChatError, setNewChatError] = useState<string | null>(null);
  const [startingChat, setStartingChat] = useState(false);

  async function startNewChat() {
    if (startingChat || askMutation.isPending) return;
    if (!selectedFamily) { setTurnsByFamily((prev) => ({ ...prev, __general__: [] })); setSessionAudienceId(null); setQuestionInput(""); return; }
    setStartingChat(true);
    setNewChatError(null);
    const family = selectedFamily;
    try {
      await startNewAssistantSession(family.id);
      const previous = hydrateTurnsFromMessages(assistantHistoryQuery.data ?? [], family.id, family.name);
      hiddenHistoryIds.current[family.id] = new Set([
        ...(hiddenHistoryIds.current[family.id] ?? []),
        ...previous.map((turn) => turn.id),
      ]);
      setTurnsByFamily((prev) => ({ ...prev, [family.id]: [], __general__: [] }));
      setSessionAudienceId(null);
      setPendingAudienceInvites(null);
      setQuestionInput("");
      setPendingQuestion(null);
      setVoiceMode(false);
      window.setTimeout(() => composerRef.current?.focus(), 0);
    } catch (error) {
      setNewChatError(error instanceof Error ? error.message : "Could not start a new chat. Please try again.");
    } finally {
      setStartingChat(false);
    }
  }

  useEffect(() => {
    if (selectedFamily && selectedFamily.id !== activeFamilyId) {
      setActiveFamilyId(selectedFamily.id);
    }
  }, [selectedFamily, activeFamilyId, setActiveFamilyId]);

  function getSessionHistory(familyId: string): AssistantHistoryTurn[] {
    return (turnsByFamily[familyId] ?? [])
      .filter((t) => Boolean(t.result?.reply))
      .slice(-6)
      .map((t) => ({ question: t.question, reply: t.result!.reply }));
  }

  const askMutation = useMutation({
    mutationFn: ({
      familyId,
      question,
      history,
      proposalId,
    }: {
      familyId: string;
      question: string;
      history: AssistantHistoryTurn[];
      proposalId?: string | null;
    }) =>
      askFamilyAssistant(familyId || null, question, {
        ...(history.length > 0 ? { history } : {}),
        ...(proposalId ? { proposalId } : {}),
        outputLanguage: preferredLanguage,
      }),
    onSuccess: (result, variables) => {
      const bucketKey = variables.familyId || "__general__";
      const turnId = `turn-${Date.now()}`;
      setPendingQuestion(null);
      if (pendingAudienceInvites && result.game_proposal) {
        setGameInviteSelections((prev) => ({ ...prev, [turnId]: pendingAudienceInvites }));
        setPendingAudienceInvites(null);
      }
      setTurnsByFamily((prev) => ({
        ...prev,
        [bucketKey]: [
          ...(prev[bucketKey] ?? []),
          { id: turnId, question: variables.question, result },
        ],
      }));
      setQuestionInput("");
      setRecentReplyPulse(true);
      if (variables.familyId) {
        queryClient.invalidateQueries({ queryKey: ["assistant-persisted-history", variables.familyId] });
      }
      if (result.execution_status === "executed" && result.navigation_target?.startsWith("/games/")) {
        navigate(result.navigation_target);
      }
    },
    onError: (err, variables) => {
      const bucketKey = variables.familyId || "__general__";
      setPendingQuestion(null);
      setTurnsByFamily((prev) => ({
        ...prev,
        [bucketKey]: [
          ...(prev[bucketKey] ?? []),
          {
            id: `turn-${Date.now()}`,
            question: variables.question,
            error: err instanceof Error ? err.message : "Could not get an answer from the assistant.",
          },
        ],
      }));
    },
  });

  function sendQuestion(question: string, proposalId?: string | null, overrideFamilyId?: string | null) {
    const trimmed = question.trim();
    if (!trimmed || askMutation.isPending) return;
    const targetFamilyId = overrideFamilyId !== undefined ? overrideFamilyId : (sessionAudience?.id ?? null);
    if (targetFamilyId && !proposalId && /^(?:please\s+)?(?:send|write|draft)\s+(?:a\s+)?(?:direct\s+)?message\s+to\b/i.test(trimmed)) {
      setMessageInstruction(trimmed);
      setQuestionInput("");
      setVoiceMode(false);
      return;
    }
    setPendingQuestion(trimmed);
    const bucketKey = targetFamilyId ?? "__general__";
    askMutation.mutate({
      familyId: targetFamilyId ?? "",
      question: trimmed,
      history: getSessionHistory(bucketKey),
      proposalId,
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendQuestion(questionInput);
  }

  function handleRetry(question: string) {
    sendQuestion(question);
  }

  const [voiceStatus, setVoiceStatus] = useState<"idle" | "recording" | "transcribing">("idle");
  const [voiceMode, setVoiceMode] = useState(false);
  const [recentReplyPulse, setRecentReplyPulse] = useState(false);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!recentReplyPulse) return;
    const t = window.setTimeout(() => setRecentReplyPulse(false), 2600);
    return () => window.clearTimeout(t);
  }, [recentReplyPulse]);

  const executeProposalMutation = useMutation({
    mutationFn: ({
      proposalId,
      invitedUserIds,
    }: {
      turnId: string;
      familyId: string;
      proposalId: string;
      invitedUserIds?: string[];
    }) =>
      executeAssistantProposal({
        proposal_id: proposalId,
        invited_user_ids: invitedUserIds,
      }),
    onSuccess: (execRes, vars) => {
      setTurnsByFamily((prev) =>
        updateTurnById(prev, vars.turnId, (t) => ({ ...t, executedProposal: execRes, executionError: undefined })),
      );
      if (execRes.experience_type === "game" && execRes.navigation_target) {
        navigate(execRes.navigation_target);
      } else if (execRes.experience_type === "story") {
        queryClient.invalidateQueries({ queryKey: ["family-stories", vars.familyId] });
      }
    },
    onError: (err, vars) => {
      setTurnsByFamily((prev) =>
        updateTurnById(prev, vars.turnId, (t) => ({
          ...t,
          executionError:
            err instanceof Error
              ? err.message
              : "Could not execute proposal. It may have expired — try generating a fresh one.",
        })),
      );
    },
  });

  const proactiveConvsQuery = useQuery({
    queryKey: ["proactive-conversations"],
    queryFn: listProactiveConversations,
  });

  const pauseProactiveMutation = useMutation({
    mutationFn: ({ familyId, paused }: { familyId: string; paused: boolean }) =>
      pauseProactiveCompanion(familyId, paused, paused ? 168 : undefined),
    onSuccess: async (_, vars) => {
      setDismissedProactiveKey("paused");
      await queryClient.invalidateQueries({ queryKey: ["proactive-suggestion", vars.familyId] });
      await queryClient.invalidateQueries({ queryKey: ["assistant-preferences", vars.familyId] });
    },
  });

  const proactiveFeedbackMutation = useMutation({
    mutationFn: ({
      item,
      action,
      rating,
    }: {
      item: ProactiveSuggestionItem;
      action: "accepted" | "dismissed" | "snoozed";
      rating?: "useful" | "not_useful";
    }) =>
      sendProactiveFeedback({
        family_id: selectedFamily!.id,
        suggestion_key: item.suggestion_key,
        experience_type: item.experience_type,
        trigger_type: item.trigger_type,
        title: item.title,
        rationale: item.rationale,
        action,
        feedback_rating: rating,
      }),
    onSuccess: (_, vars) => {
      setDismissedProactiveKey(vars.item.suggestion_key);
      queryClient.invalidateQueries({ queryKey: ["proactive-suggestion", selectedFamily?.id] });
      if (vars.action === "accepted") {
        sendQuestion(vars.item.suggested_prompt);
      }
    },
  });

  const confirmActivityMutation = useMutation({
    mutationFn: ({
      turnId,
      familyId,
      proposal,
    }: {
      turnId: string;
      familyId: string;
      proposal: ActivityProposal;
    }) => {
      const draft = activityDrafts[turnId];
      const todayIso = new Date().toISOString().slice(0, 10);
      const resolvedDate = draft?.activity_date?.trim() || proposal.activity_date || todayIso;
      const resolvedTitle = draft?.title?.trim() || proposal.title;
      const resolvedLocation =
        draft !== undefined ? (draft.location.trim() || null) : (proposal.location ?? null);
      return createFamilyActivity({
        family_id: familyId,
        title: resolvedTitle,
        description: formatActivityProposalDescription(proposal),
        category: proposal.category,
        activity_date: resolvedDate,
        start_time: proposal.start_time ?? null,
        end_time: proposal.end_time ?? null,
        location: resolvedLocation,
        status: "proposed",
        participant_ids: proposal.suggested_participant_ids,
        idempotency_key: turnId,
      });
    },
    onSuccess: (created, vars) => {
      setEditingActivityTurnId(null);
      setTurnsByFamily((prev) =>
        updateTurnById(prev, vars.turnId, (t) => ({ ...t, createdActivity: created })),
      );
    },
  });

  const confirmTaskMutation = useMutation({
    mutationFn: async ({
      turnId,
      recIndex,
      familyId,
      proposal,
    }: {
      turnId: string;
      recIndex: number;
      familyId: string;
      proposal: TaskProposal;
    }) => {
      if (proposal.action === "update" && proposal.task_id) {
        return completeFamilyTask(proposal.task_id);
      }
      const draft = taskDrafts[`${turnId}-${recIndex}`];
      return createFamilyTask({
        family_id: familyId,
        title: draft?.title?.trim() || proposal.title,
        description: proposal.description,
        assigned_to: proposal.assigned_to_id ?? null,
        due_date: proposal.due_date ?? null,
        priority: draft?.priority ?? proposal.priority,
        activity_id: proposal.activity_id ?? null,
        idempotency_key: `ai-task-${turnId}-${recIndex}`,
      });
    },
    onSuccess: (saved, vars) => {
      setEditingTaskKey(null);
      setTurnsByFamily((prev) =>
        updateTurnById(prev, vars.turnId, (t) => ({
          ...t,
          confirmedTasks: { ...(t.confirmedTasks ?? {}), [vars.recIndex]: saved },
        })),
      );
    },
  });

  const threadRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const voiceDockRef = useRef<HTMLDivElement>(null);
  const selectedFamilyId = selectedFamily?.id;
  const turnCount = selectedFamilyId ? (turnsByFamily[selectedFamilyId]?.length ?? 0) : 0;
  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [turnCount, pendingQuestion, selectedFamilyId]);

  if (familiesQuery.isPending) {
    return <PageSkeleton cards={2} />;
  }

  const activeBucketKey = sessionAudience?.id ?? (turnsByFamily["__general__"]?.length ? "__general__" : (selectedFamily?.id ?? "__general__"));
  const turns = turnsByFamily[activeBucketKey] ?? [];

  const otherMembers = (membersQuery.data ?? []).filter((m) => m.user_id !== user?.id);
  const activeProactive =
    proactiveQuery.data?.suggestion &&
    proactiveQuery.data.suggestion.suggestion_key !== dismissedProactiveKey
      ? proactiveQuery.data.suggestion
      : null;

  const firstName =
    (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0] ||
    user?.email?.split("@")[0] ||
    "there";

  const latestTurn = turns[turns.length - 1];
  const hasActiveHostingProposal = Boolean(
    latestTurn?.result &&
      ((latestTurn.result.game_proposal && !latestTurn.gameDismissed) ||
        (latestTurn.result.story_proposal && !latestTurn.storyDismissed) ||
        latestTurn.result.activity_proposal),
  );
  const companionState: CompanionState =
    voiceStatus === "recording"
      ? "listening"
      : askMutation.isPending || voiceStatus === "transcribing"
        ? "thinking"
        : hasActiveHostingProposal
          ? "hosting"
          : recentReplyPulse
            ? "responding"
            : "idle";

  return (
    <div className="assistant-page assistant-studio nexa-canvas">
      <header className="nexa-topbar">
        <div className="nexa-topbar-left">
          {voiceMode ? (
            <button
              type="button"
              className="nexa-circle-btn"
              aria-label="Back to assistant"
              onClick={() => setVoiceMode(false)}
            >
              <ArrowLeft size={17} />
            </button>
          ) : (
            <span className="nexa-avatar-badge" aria-hidden="true">
              {firstName.charAt(0).toUpperCase()}
            </span>
          )}
          {sessionAudience ? (
            <button
              type="button"
              className="nexa-audience-pill"
              aria-label={`Change audience (${sessionAudience.name})`}
              onClick={() => {
                setSessionAudienceId(null);
                setPendingAudienceInvites(null);
              }}
            >
              <UsersRound size={12} aria-hidden="true" />
              <span>{sessionAudience.name}</span>
              <X size={11} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <h1 className="nexa-title">
          {voiceMode ? "Your Voice Assistant" : "Family AI Assistant"}
        </h1>

        <div className="nexa-topbar-actions">
          {selectedFamily && (
            <button type="button" className="nexa-glass-btn" onClick={() => { setMessageInstruction(""); setVoiceMode(false); }}>
              <Send size={13} aria-hidden="true" /> <span>Message</span>
            </button>
          )}
          <button
            type="button"
            className="nexa-glass-btn"
            aria-label="New Chat"
            disabled={startingChat || askMutation.isPending}
            onClick={() => void startNewChat()}
          >
            <RefreshCw size={13} aria-hidden="true" /> <span>{startingChat ? "Starting..." : "New Chat"}</span>
          </button>
          <button type="button" className="nexa-glass-btn" aria-label="Stories" onClick={() => setShowStories(true)}>
            <BookOpen size={13} aria-hidden="true" /> <span>Stories</span>
          </button>
          <button type="button" className="nexa-glass-btn" aria-label="Preferences" onClick={() => setShowPrefs(true)}>
            <SlidersHorizontal size={13} aria-hidden="true" /> <span>Preferences</span>
          </button>
          <button
            type="button"
            className={`nexa-circle-btn ${voiceMode ? "nexa-circle-active" : ""}`}
            aria-label={voiceMode ? "Exit voice assistant" : "Open voice assistant"}
            onClick={() => setVoiceMode((v) => !v)}
          >
            <Mic size={16} />
          </button>
        </div>
      </header>

      {messageInstruction !== null && selectedFamily && (
        <FamilyMessageComposer
          key={selectedFamily.id}
          familyId={selectedFamily.id}
          members={membersQuery.data ?? []}
          userId={user?.id}
          initialInstruction={messageInstruction}
          onClose={() => setMessageInstruction(null)}
        />
      )}

      {newChatError && <div className="status-banner status-error" role="alert">{newChatError}</div>}

      {(() => {
        const activeConvSummary = selectedFamily ? (proactiveConvsQuery.data ?? []).find(
          (c) => c.family_id === selectedFamily.id && c.unread_count > 0,
        ) : null;
        if (!activeConvSummary) return null;
        return (
          <section className="nexa-glass-banner" aria-label="Unread companion message">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="unread-pill">{activeConvSummary.unread_count}</span>
                <span style={{ fontSize: 13 }}>
                  <strong>MyFamily Assistant</strong> sent you a direct message: {activeConvSummary.last_message_preview}
                </span>
              </div>
              <Link to={`/chat?assistant=${encodeURIComponent(selectedFamily!.id)}`} className="nexa-glass-btn nexa-glass-btn-accent">
                Reply in Messages →
              </Link>
            </div>
          </section>
        );
      })()}

      {activeProactive && (
        <section className="nexa-glass-banner" aria-label="Proactive suggestion">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "grid", gap: 4, flex: "1 1 280px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "#ffd2a6" }}>
                <Sparkles size={14} aria-hidden="true" />
                <span>{activeProactive.title}</span>
                {activeProactive.is_fictional && (
                  <span className="nexa-badge">Fictional</span>
                )}
              </div>
              <p style={{ margin: 0, fontSize: 13 }}>{activeProactive.message}</p>
              <p style={{ margin: 0, fontSize: 11.5, opacity: 0.78 }}>{activeProactive.rationale}</p>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="nexa-glass-btn nexa-glass-btn-accent"
                disabled={proactiveFeedbackMutation.isPending}
                onClick={() => proactiveFeedbackMutation.mutate({ item: activeProactive, action: "accepted", rating: "useful" })}
              >
                Try it
              </button>
              <button
                type="button"
                className="nexa-glass-btn"
                disabled={proactiveFeedbackMutation.isPending}
                onClick={() => proactiveFeedbackMutation.mutate({ item: activeProactive, action: "snoozed" })}
              >
                <Clock size={13} aria-hidden="true" /> Snooze
              </button>
              <button
                type="button"
                className="nexa-glass-btn"
                disabled={proactiveFeedbackMutation.isPending}
                onClick={() => proactiveFeedbackMutation.mutate({ item: activeProactive, action: "dismissed", rating: "not_useful" })}
              >
                <X size={13} aria-hidden="true" /> Dismiss
              </button>
              <button
                type="button"
                className="nexa-glass-btn"
                disabled={pauseProactiveMutation.isPending}
                onClick={() => selectedFamily && pauseProactiveMutation.mutate({ familyId: selectedFamily.id, paused: true })}
              >
                Pause 7d
              </button>
            </div>
          </div>
        </section>
      )}

      {voiceMode ? (
        <section className="nexa-voice-stage" aria-label="Voice assistant stage">
          <div className="nexa-voice-prompt">
            <h2>Hi, 👋 I&apos;m Your Voice Assistant.</h2>
            <p>How Can I Help {sessionAudience?.name ?? selectedFamily?.name ?? "you"}?</p>
          </div>

          <CompanionOrb
            state={companionState}
            size="lg"
            label={voiceStatus === "recording" ? "Stop recording" : "Start voice recording"}
            onClick={() => {
              voiceDockRef.current?.querySelector<HTMLButtonElement>(
                voiceStatus === "recording" ? 'button[aria-label="Stop recording"]' : 'button[aria-label="Speak message"]',
              )?.click();
            }}
          />

          <p className="nexa-voice-caption">
            {pendingQuestion
              ? `Thinking about "${pendingQuestion}"...`
              : "I can just speak and get help instantly, it feels like having a personal companion ready anytime."}
          </p>

          <div className="nexa-voice-dock" ref={voiceDockRef}>
            <button
              type="button"
              className="nexa-circle-btn nexa-circle-lg"
              aria-label="Switch to text chat"
              onClick={() => {
                setVoiceMode(false);
                window.setTimeout(() => composerRef.current?.focus(), 0);
              }}
            >
              <Pencil size={18} />
            </button>
            <div className="nexa-voice-mic-hero">
              <VoiceMicRecorder
                disabled={askMutation.isPending}
                preferredLanguage={preferredLanguage}
                large
                onStatusChange={setVoiceStatus}
                onTranscribed={(text) => {
                  setQuestionInput((prev) => (prev ? `${prev} ${text}` : text));
                  setVoiceMode(false);
                }}
              />
            </div>
            <button
              type="button"
              className="nexa-circle-btn nexa-circle-lg"
              aria-label="Close voice mode"
              onClick={() => setVoiceMode(false)}
            >
              <X size={18} />
            </button>
          </div>
        </section>
      ) : (
        <section className="nexa-chat-shell assistant-studio-chat">
          {turns.length === 0 && !pendingQuestion ? (
            <div className="nexa-welcome-stage">
              <div className="nexa-welcome-hero">
                <CompanionOrb
                  state={companionState}
                  size="md"
                  label="Open voice assistant"
                  onClick={() => setVoiceMode(true)}
                />
                <h2>Welcome, {firstName} 👋</h2>
                <p>How May I Assist You Today?</p>
              </div>

              <div className="nexa-chip-grid">
                <button
                  type="button"
                  className="nexa-chip-pill"
                  onClick={() => sendQuestion("Create a fun group game for us.")}
                  disabled={askMutation.isPending}
                >
                  <Gamepad2 size={14} aria-hidden="true" /> Launch a Game
                </button>
                <button
                  type="button"
                  className="nexa-chip-pill"
                  onClick={() => sendQuestion("Catch me up on recent chats.")}
                  disabled={askMutation.isPending}
                >
                  <Sparkles size={14} aria-hidden="true" /> Quick Catch-Up
                </button>
                <button
                  type="button"
                  className="nexa-chip-pill"
                  onClick={() => sendQuestion("Tell us a fun collaborative story.")}
                  disabled={askMutation.isPending}
                >
                  <BookOpen size={14} aria-hidden="true" /> Co-Write Story
                </button>
                <button
                  type="button"
                  className="nexa-chip-pill"
                  onClick={() => sendQuestion("Suggest something fun for our group.")}
                  disabled={askMutation.isPending}
                >
                  <CalendarPlus size={14} aria-hidden="true" /> Bonding Activity
                </button>
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="nexa-chip-pill question-chip"
                    onClick={() => {
                      setQuestionInput(q);
                      composerRef.current?.focus();
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="assistant-thread nexa-thread" ref={threadRef} role="log" aria-label="Assistant conversation" aria-live="polite">
            {turns.length === 0 && !pendingQuestion ? null : (
              turns.map((turn) => (
              <motion.div
                key={turn.id}
                className="assistant-turn"
                initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
              >
                <div className="assistant-msg-user">
                  <span>{turn.question}</span>
                </div>

                {turn.error ? (
                  <div className="status-banner status-error" role="alert">
                    <AlertCircle size={15} aria-hidden="true" />
                    <span>{turn.error}</span>
                    <button
                      type="button"
                      className="button button-outline retry-btn"
                      onClick={() => handleRetry(turn.question)}
                    >
                      <RefreshCw size={12} aria-hidden="true" /> Retry
                    </button>
                  </div>
                ) : turn.result ? (
                  <div className="assistant-msg-ai">
                    <div className="assistant-ai-head">
                      <Bot size={15} aria-hidden="true" />
                      <span>Family AI Assistant · {turn.result.family_name}</span>
                    </div>
                    <p>{sanitizeAssistantText(turn.result.reply)}</p>
                    <div style={{ marginTop: 6 }}>
                      <MessageListenButton
                        messageId={`asst-${turn.id}-${preferredLanguage}`}
                        text={sanitizeAssistantText(turn.result.reply)}
                        languageCode={preferredLanguage}
                        useArbitraryText
                        label="Listen"
                      />
                    </div>

                    {turn.result.confidence_note && (
                      <p className="muted-copy" style={{ fontSize: 11.5 }}>
                        {sanitizeAssistantText(turn.result.confidence_note)}
                      </p>
                    )}

                    {(turn.result.findings?.length ?? 0) > 0 && (
                      <div className="assistant-findings" aria-label="Key findings">
                        {turn.result.findings!.map((finding, idx) => (
                          <div key={idx} className={`finding-pill finding-${finding.kind}`}>
                            <span className="finding-kind">{FINDING_LABELS[finding.kind]}</span>
                            <span>{sanitizeAssistantText(finding.text)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {turn.result.audience_selection_required && (turn.result.audience_options?.length ?? 0) > 0 && (
                      <AudiencePickerCard
                        promptText={turn.result.clarification_question || turn.result.reply}
                        options={turn.result.audience_options!}
                        disabled={askMutation.isPending}
                        onSelectAudience={({ familyId, invitedUserIds }) => {
                          setSessionAudienceId(familyId);
                          setActiveFamilyId(familyId);
                          if (invitedUserIds && invitedUserIds.length > 0) {
                            setPendingAudienceInvites(invitedUserIds);
                          } else {
                            setPendingAudienceInvites(null);
                          }
                          sendQuestion(turn.question, null, familyId);
                        }}
                      />
                    )}

                    {turn.executionError && (
                      <div className="status-banner status-error" role="alert">
                        <AlertCircle size={14} aria-hidden="true" />
                        <span>{turn.executionError}</span>
                      </div>
                    )}

                    {turn.result.game_proposal && !turn.gameDismissed && (() => {
                      const gp = turn.result.game_proposal;
                      const invited = gameInviteSelections[turn.id] ?? otherMembers.map((m) => m.user_id);
                      return (
                        <div className="proposal-card experience-card experience-card-game">
                          <div className="proposal-card-head">
                            <Gamepad2 size={15} aria-hidden="true" />
                            <strong>Game Proposal: {gp.title}</strong>
                          </div>
                          <p className="muted-copy" style={{ fontSize: 12.5 }}>{gp.description}</p>
                          <div className="activity-meta-list" style={{ marginTop: 4 }}>
                            {gp.game_type && <span>Type: {gp.game_type}</span>}
                            <span>Rounds: {gp.total_rounds}</span>
                            <span>Difficulty: {gp.difficulty}</span>
                            {gp.estimated_duration_minutes && <span>~{gp.estimated_duration_minutes} min</span>}
                            <span>Questions ready: {gp.questions.length}</span>
                          </div>
                          {gp.objective && (
                            <p style={{ fontSize: 12, marginTop: 6 }}>
                              <strong>Objective:</strong> {gp.objective}
                            </p>
                          )}
                          {gp.rules.length > 0 && (
                            <ul className="proposal-workflow">
                              {gp.rules.slice(0, 3).map((r, i) => <li key={i}>{r}</li>)}
                            </ul>
                          )}
                          {otherMembers.length > 0 && !turn.executedProposal && (
                            <div className="participant-checklist" style={{ marginTop: 8 }}>
                              {otherMembers.map((m) => (
                                <label key={m.user_id} className="participant-check-item">
                                  <input
                                    type="checkbox"
                                    checked={invited.includes(m.user_id)}
                                    onChange={() =>
                                      setGameInviteSelections((prev) => ({
                                        ...prev,
                                        [turn.id]: invited.includes(m.user_id)
                                          ? invited.filter((id) => id !== m.user_id)
                                          : [...invited, m.user_id],
                                      }))
                                    }
                                  />
                                  <span>{m.full_name}</span>
                                </label>
                              ))}
                            </div>
                          )}
                          {turn.executedProposal ? (
                            <div className="status-banner status-success" style={{ marginTop: 8, marginBottom: 0 }}>
                              <Check size={14} aria-hidden="true" /> {turn.executedProposal.message}{" "}
                              <Link to={turn.executedProposal.navigation_target} className="text-link">
                                Open Game Lobby →
                              </Link>
                            </div>
                          ) : (
                            <div className="form-actions" style={{ marginTop: 8 }}>
                              <button
                                type="button"
                                className="button button-dark"
                                disabled={!turn.result.proposal_id || executeProposalMutation.isPending}
                                onClick={() =>
                                  executeProposalMutation.mutate({
                                    turnId: turn.id,
                                    familyId: turn.result!.family_id,
                                    proposalId: turn.result!.proposal_id!,
                                    invitedUserIds: invited,
                                  })
                                }
                              >
                                {executeProposalMutation.isPending ? (
                                  <Loader2 size={14} className="spin" aria-hidden="true" />
                                ) : (
                                  <Check size={14} aria-hidden="true" />
                                )}
                                Confirm &amp; Open Game Lobby
                              </button>
                              {turn.result.proposal_id && (
                                <>
                                  <button
                                    type="button"
                                    className="button button-outline"
                                    disabled={askMutation.isPending}
                                    onClick={() => sendQuestion("Another game.", turn.result!.proposal_id)}
                                  >
                                    Another Game
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-outline"
                                    disabled={askMutation.isPending}
                                    onClick={() => sendQuestion("Make it harder.", turn.result!.proposal_id)}
                                  >
                                    Harder
                                  </button>
                                  <button
                                    type="button"
                                    className="button button-outline"
                                    disabled={askMutation.isPending}
                                    onClick={() => sendQuestion("Make it 7 rounds.", turn.result!.proposal_id)}
                                  >
                                    7 Rounds
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className="button button-outline"
                                onClick={() =>
                                  setTurnsByFamily((prev) => ({
                                    ...prev,
                                    [activeBucketKey]: (prev[activeBucketKey] ?? []).map((t) =>
                                      t.id === turn.id ? { ...t, gameDismissed: true } : t,
                                    ),
                                  }))
                                }
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {turn.result.story_proposal && !turn.storyDismissed && (() => {
                      const sp = turn.result.story_proposal;
                      return (
                        <div className="proposal-card experience-card experience-card-story">
                          <div className="proposal-card-head">
                            <BookOpen size={15} aria-hidden="true" />
                            <strong>Fictional Collaborative Story: {sp.title}</strong>
                            <span className="role-badge role-member" style={{ marginLeft: "auto" }}>
                              Chapter {sp.chapter_number} · {sp.genre}
                            </span>
                          </div>
                          {sp.premise && (
                            <p className="muted-copy" style={{ fontSize: 12 }}>{sp.premise}</p>
                          )}
                          {sp.twist_prompt && (
                            <p className="muted-copy" style={{ fontSize: 12, marginTop: 4 }}>
                              <strong>Next twist idea:</strong> {sp.twist_prompt}
                            </p>
                          )}
                          {turn.executedProposal ? (
                            <div className="status-banner status-success" style={{ marginTop: 8, marginBottom: 0 }}>
                              <Check size={14} aria-hidden="true" /> {turn.executedProposal.message}{" "}
                              <button
                                type="button"
                                className="text-link"
                                style={{ background: "none", border: 0, cursor: "pointer" }}
                                onClick={() => setShowStories(true)}
                              >
                                Open Stories &amp; Add Chapter →
                              </button>
                            </div>
                          ) : (
                            <div className="form-actions" style={{ marginTop: 8 }}>
                              <button
                                type="button"
                                className="button button-dark"
                                disabled={!turn.result.proposal_id || executeProposalMutation.isPending}
                                onClick={() =>
                                  executeProposalMutation.mutate({
                                    turnId: turn.id,
                                    familyId: turn.result!.family_id,
                                    proposalId: turn.result!.proposal_id!,
                                  })
                                }
                              >
                                <Check size={14} aria-hidden="true" /> Save Story
                              </button>
                              <button
                                type="button"
                                className="button button-outline"
                                onClick={() =>
                                  setTurnsByFamily((prev) => ({
                                    ...prev,
                                    [activeBucketKey]: (prev[activeBucketKey] ?? []).map((t) =>
                                      t.id === turn.id ? { ...t, storyDismissed: true } : t,
                                    ),
                                  }))
                                }
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {turn.result.activity_proposal && !turn.proposalDismissed && (() => {
                      const actProp = turn.result.activity_proposal;
                      const todayIso = new Date().toISOString().slice(0, 10);
                      const isEditingAct = editingActivityTurnId === turn.id;
                      const actDraft = activityDrafts[turn.id] ?? {
                        title: actProp.title,
                        activity_date: actProp.activity_date ?? todayIso,
                        location: actProp.location ?? "",
                      };
                      const canConfirm = Boolean(actProp.ready_to_confirm && (actProp.activity_date || actDraft.activity_date));
                      return (
                        <div className="proposal-card experience-card experience-card-activity">
                          <div className="proposal-card-head">
                            <CalendarPlus size={15} aria-hidden="true" />
                            <strong>Proposed Activity: {actDraft.title}</strong>
                          </div>
                          {actProp.description && (
                            <p className="muted-copy" style={{ marginTop: 2, marginBottom: 6, fontSize: 12.5 }}>
                              {sanitizeAssistantText(actProp.description)}
                            </p>
                          )}
                          <div className="activity-meta-list">
                            {actProp.duration_minutes && <span>Duration: {actProp.duration_minutes} min</span>}
                            {actProp.participant_count && <span>Participants: {actProp.participant_count}</span>}
                            {actProp.participation_mode && <span>Mode: {actProp.participation_mode.replace("_", "-")}</span>}
                            {actProp.difficulty && <span>Difficulty: {actProp.difficulty}</span>}
                            <span>Date: {actProp.activity_date ?? (isEditingAct ? actDraft.activity_date : "Flexible (today if confirmed)")}</span>
                            {actProp.start_time && <span>Time: {actProp.start_time}</span>}
                            {actDraft.location && <span>Location: {actDraft.location}</span>}
                          </div>
                          {(actProp.materials?.length ?? 0) > 0 && (
                            <p className="muted-copy" style={{ marginTop: 6, fontSize: 12 }}>
                              <strong>Materials:</strong> {actProp.materials!.join(", ")}
                            </p>
                          )}
                          {(actProp.instructions?.length ?? 0) > 0 && (
                            <div style={{ marginTop: 6 }}>
                              <strong style={{ fontSize: 12 }}>How to play:</strong>
                              <ol className="proposal-workflow">
                                {actProp.instructions!.slice(0, 4).map((step, i) => (
                                  <li key={i}>{sanitizeAssistantText(step)}</li>
                                ))}
                              </ol>
                            </div>
                          )}
                          {(actProp.rules?.length ?? 0) > 0 && (
                            <div style={{ marginTop: 6 }}>
                              <strong style={{ fontSize: 12 }}>Rules:</strong>
                              <ul className="proposal-workflow">
                                {actProp.rules!.slice(0, 4).map((rule, i) => (
                                  <li key={i}>{sanitizeAssistantText(rule)}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {actProp.reason && (
                            <p className="muted-copy" style={{ marginTop: 6, fontSize: 12 }}>
                              <strong>Why this suits your group:</strong> {sanitizeAssistantText(actProp.reason)}
                            </p>
                          )}
                          {isEditingAct && !turn.createdActivity && (
                            <div className="proposal-edit-row">
                              <input
                                type="text"
                                aria-label="Edit proposed activity title"
                                value={actDraft.title}
                                onChange={(e) =>
                                  setActivityDrafts((prev) => ({
                                    ...prev,
                                    [turn.id]: { ...actDraft, title: e.target.value },
                                  }))
                                }
                              />
                              <input
                                type="date"
                                aria-label="Edit proposed activity date"
                                value={actDraft.activity_date}
                                onChange={(e) =>
                                  setActivityDrafts((prev) => ({
                                    ...prev,
                                    [turn.id]: { ...actDraft, activity_date: e.target.value },
                                  }))
                                }
                              />
                              <input
                                type="text"
                                aria-label="Edit proposed activity location"
                                placeholder="Location or Remote"
                                value={actDraft.location}
                                onChange={(e) =>
                                  setActivityDrafts((prev) => ({
                                    ...prev,
                                    [turn.id]: { ...actDraft, location: e.target.value },
                                  }))
                                }
                              />
                            </div>
                          )}
                          {turn.createdActivity ? (
                            <div className="status-banner status-success" style={{ marginTop: 8, marginBottom: 0 }}>
                              <Check size={14} aria-hidden="true" /> Created &quot;{turn.createdActivity.title}&quot;.{" "}
                              <Link to="/activities" className="text-link">View in Activities →</Link>
                            </div>
                          ) : canConfirm ? (
                            <div className="form-actions" style={{ marginTop: 8 }}>
                              <button
                                type="button"
                                className="button button-dark"
                                disabled={confirmActivityMutation.isPending}
                                onClick={() =>
                                  confirmActivityMutation.mutate({
                                    turnId: turn.id,
                                    familyId: turn.result!.family_id,
                                    proposal: actProp,
                                  })
                                }
                              >
                                {confirmActivityMutation.isPending ? (
                                  <Loader2 size={14} className="spin" aria-hidden="true" />
                                ) : (
                                  <Check size={14} aria-hidden="true" />
                                )}
                                Confirm &amp; Create Activity
                              </button>
                              <button
                                type="button"
                                className="button button-outline"
                                onClick={() => setEditingActivityTurnId(isEditingAct ? null : turn.id)}
                              >
                                <Pencil size={13} aria-hidden="true" /> {isEditingAct ? "Done" : "Edit"}
                              </button>
                              <button
                                type="button"
                                className="button button-outline"
                                onClick={() =>
                                  setTurnsByFamily((prev) => ({
                                    ...prev,
                                    [activeBucketKey]: (prev[activeBucketKey] ?? []).map((t) =>
                                      t.id === turn.id ? { ...t, proposalDismissed: true } : t,
                                    ),
                                  }))
                                }
                              >
                                Dismiss
                              </button>
                            </div>
                          ) : (
                            <p className="muted-copy" style={{ marginTop: 6 }}>
                              Provide the missing details ({actProp.missing_fields.join(", ") || "date"}) to confirm creation.
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {(() => {
                      const taskCards =
                        turn.result.recommended_tasks && turn.result.recommended_tasks.length > 0
                          ? turn.result.recommended_tasks
                          : turn.result.task_proposal
                            ? [turn.result.task_proposal]
                            : [];
                      return taskCards.map((taskProp, recIndex) => {
                        if (turn.dismissedTasks?.[recIndex]) return null;
                        const confirmed = turn.confirmedTasks?.[recIndex];
                        const draftKey = `${turn.id}-${recIndex}`;
                        const isEditing = editingTaskKey === draftKey;
                        const draft = taskDrafts[draftKey] ?? {
                          title: taskProp.title,
                          priority: taskProp.priority,
                        };
                        return (
                          <div key={draftKey} className="proposal-card experience-card experience-card-task">
                            <div className="proposal-card-head">
                              <Sparkles size={15} aria-hidden="true" />
                              <strong>
                                {taskCards.length > 1 ? `#${recIndex + 1} ` : ""}
                                Proposed Task ({taskProp.action === "update" ? "Update" : "Create"}):{" "}
                                {draft.title}
                              </strong>
                            </div>
                            <div className="activity-meta-list">
                              <span>Assigned to: {taskProp.assigned_to_name ?? "Unassigned"}</span>
                              <span>Priority: {draft.priority}</span>
                              {taskProp.due_date && <span>Due: {taskProp.due_date}</span>}
                            </div>
                            {taskProp.reason && (
                              <p className="muted-copy" style={{ marginTop: 6, fontSize: 12 }}>
                                <strong>Why:</strong> {sanitizeAssistantText(taskProp.reason)}
                              </p>
                            )}
                            {(taskProp.workflow_steps?.length ?? 0) > 0 && (
                              <ol className="proposal-workflow">
                                {taskProp.workflow_steps!.map((step, sIdx) => (
                                  <li key={sIdx}>{sanitizeAssistantText(step)}</li>
                                ))}
                              </ol>
                            )}
                            {isEditing && !confirmed && (
                              <div className="proposal-edit-row">
                                <input
                                  type="text"
                                  aria-label="Edit proposed task title"
                                  value={draft.title}
                                  onChange={(e) =>
                                    setTaskDrafts((prev) => ({
                                      ...prev,
                                      [draftKey]: { ...draft, title: e.target.value },
                                    }))
                                  }
                                />
                                <select
                                  aria-label="Edit proposed task priority"
                                  value={draft.priority}
                                  onChange={(e) =>
                                    setTaskDrafts((prev) => ({
                                      ...prev,
                                      [draftKey]: { ...draft, priority: e.target.value as TaskPriority },
                                    }))
                                  }
                                >
                                  <option value="low">low</option>
                                  <option value="medium">medium</option>
                                  <option value="high">high</option>
                                  <option value="urgent">urgent</option>
                                </select>
                              </div>
                            )}
                            {confirmed ? (
                              <div className="status-banner status-success" style={{ marginTop: 8, marginBottom: 0 }}>
                                <Check size={14} aria-hidden="true" /> Saved &quot;{confirmed.title}&quot;.{" "}
                                <Link to="/tasks" className="text-link">View in Tasks →</Link>
                              </div>
                            ) : taskProp.ready_to_confirm ? (
                              <div className="form-actions" style={{ marginTop: 8 }}>
                                <button
                                  type="button"
                                  className="button button-dark"
                                  disabled={confirmTaskMutation.isPending}
                                  onClick={() =>
                                    confirmTaskMutation.mutate({
                                      turnId: turn.id,
                                      recIndex,
                                      familyId: turn.result!.family_id,
                                      proposal: taskProp,
                                    })
                                  }
                                >
                                  {confirmTaskMutation.isPending ? (
                                    <Loader2 size={14} className="spin" aria-hidden="true" />
                                  ) : (
                                    <Check size={14} aria-hidden="true" />
                                  )}
                                  {taskProp.action === "update"
                                    ? "Confirm Task Update"
                                    : "Confirm & Create Task"}
                                </button>
                                {taskProp.action === "create" && (
                                  <button
                                    type="button"
                                    className="button button-outline"
                                    onClick={() => setEditingTaskKey(isEditing ? null : draftKey)}
                                  >
                                    <Pencil size={13} aria-hidden="true" /> {isEditing ? "Done" : "Edit"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() =>
                                    setTurnsByFamily((prev) => ({
                                      ...prev,
                                      [activeBucketKey]: (prev[activeBucketKey] ?? []).map((t) =>
                                        t.id === turn.id
                                          ? {
                                              ...t,
                                              dismissedTasks: { ...(t.dismissedTasks ?? {}), [recIndex]: true },
                                            }
                                          : t,
                                      ),
                                    }))
                                  }
                                >
                                  Dismiss
                                </button>
                              </div>
                            ) : (
                              <p className="muted-copy" style={{ marginTop: 6 }}>
                                Provide missing details ({taskProp.missing_fields.join(", ") || "details"}) to confirm.
                              </p>
                            )}
                          </div>
                        );
                      });
                    })()}

                    {(turn.result.suggested_followups?.length ?? 0) > 0 && (
                      <div className="suggested-questions" style={{ marginTop: 4, marginBottom: 0 }}>
                        {turn.result.suggested_followups!.map((fq) => (
                          <button
                            key={fq}
                            type="button"
                            className="question-chip"
                            onClick={() => sendQuestion(fq, turn.result?.proposal_id)}
                          >
                            {sanitizeAssistantText(fq)}
                          </button>
                        ))}
                      </div>
                    )}

                    {turn.result.sources.length > 0 && (
                      <div className="source-refs" aria-label="Source references">
                        {turn.result.sources.map((src) => (
                          <button
                            key={src.message_id}
                            type="button"
                            className="source-ref-chip"
                            title={`${src.conversation_title} · ${src.timestamp}`}
                            onClick={() =>
                              navigate(
                                `/chat?conv=${encodeURIComponent(src.conversation_id)}&msg=${encodeURIComponent(src.message_id)}`,
                              )
                            }
                          >
                            <Megaphone size={11} aria-hidden="true" />
                            <span>
                              {src.sender_name} ({src.conversation_title}): “{src.snippet}”
                            </span>
                            <ArrowUpRight size={11} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </motion.div>
            ))
          )}

          {pendingQuestion && (
            <div className="assistant-turn">
              <div className="assistant-msg-user">
                <span>{pendingQuestion}</span>
              </div>
              <div className="assistant-thinking" role="status" aria-live="polite">
                <Loader2 size={15} className="spin" aria-hidden="true" /> Thinking for {sessionAudience?.name ?? selectedFamily?.name ?? "you"}...
                <span className="thinking-dots" aria-hidden="true"><span /><span /><span /></span>
              </div>
            </div>
          )}
        </div>

        <form className="nexa-composer-pill assistant-composer" onSubmit={handleSubmit}>
          <button
            type="button"
            className="nexa-circle-btn"
            aria-label="Open voice assistant"
            onClick={() => setVoiceMode(true)}
          >
            <Plus size={16} />
          </button>
          <input
            type="text"
            className="nexa-composer-input"
            ref={composerRef}
            aria-label="Ask a question about your family"
            placeholder="Any Questions...?"
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            disabled={askMutation.isPending}
          />
          <VoiceMicRecorder
            disabled={askMutation.isPending}
            preferredLanguage={preferredLanguage}
            onStatusChange={setVoiceStatus}
            onTranscribed={(text) => setQuestionInput((prev) => (prev ? `${prev} ${text}` : text))}
          />
          <button
            type="submit"
            className="nexa-send-btn"
            aria-label="Ask"
            disabled={askMutation.isPending || !questionInput.trim()}
          >
            {askMutation.isPending ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
            <span>Ask</span>
          </button>
        </form>
      </section>
      )}

      {showPrefs && selectedFamily && createPortal(
        <AssistantPreferencesDrawer
          familyId={selectedFamily.id}
          familyName={selectedFamily.name}
          onClose={() => setShowPrefs(false)}
        />,
        document.body,
      )}

      {showStories && selectedFamily && createPortal(
        <StoryLibraryPanel
          familyId={selectedFamily.id}
          familyName={selectedFamily.name}
          onClose={() => setShowStories(false)}
        />,
        document.body,
      )}
    </div>
  );
}
