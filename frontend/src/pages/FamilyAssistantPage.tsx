import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  CalendarPlus,
  Check,
  CircleHelp,
  Loader2,
  Megaphone,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import {
  askFamilyAssistant,
  completeFamilyTask,
  createFamilyActivity,
  createFamilyTask,
  listFamilies,
} from "../lib/api";
import type {
  ActivityProposal,
  ActivityRecord,
  AssistantChatResult,
  AssistantFinding,
  AssistantHistoryTurn,
  TaskPriority,
  TaskProposal,
  TaskRecord,
} from "../lib/api";
import { useUiStore } from "../uiStore";

const SUGGESTED_QUESTIONS = [
  "What are our latest family plans?",
  "Propose a best task.",
  "Suggest something fun for our group.",
  "Did anyone volunteer for a task?",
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
};

export function FamilyAssistantPage() {
  const navigate = useNavigate();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);
  const setActiveFamilyId = useUiStore((s) => s.setActiveFamilyId);

  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const families = familiesQuery.data ?? [];
  const selectedFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;

  const [questionInput, setQuestionInput] = useState("");
  const [turnsByFamily, setTurnsByFamily] = useState<Record<string, AssistantTurn[]>>({});
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [editingTaskKey, setEditingTaskKey] = useState<string | null>(null);
  const [taskDrafts, setTaskDrafts] = useState<Record<string, { title: string; priority: TaskPriority }>>({});
  const [editingActivityTurnId, setEditingActivityTurnId] = useState<string | null>(null);
  const [activityDrafts, setActivityDrafts] = useState<Record<string, { title: string; activity_date: string; location: string }>>({});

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
    }: {
      familyId: string;
      question: string;
      history: AssistantHistoryTurn[];
    }) => (history.length > 0 ? askFamilyAssistant(familyId, question, { history }) : askFamilyAssistant(familyId, question)),
    onSuccess: (result, variables) => {
      setPendingQuestion(null);
      setTurnsByFamily((prev) => ({
        ...prev,
        [variables.familyId]: [
          ...(prev[variables.familyId] ?? []),
          { id: `turn-${Date.now()}`, question: variables.question, result },
        ],
      }));
      setQuestionInput("");
    },
    onError: (err, variables) => {
      setPendingQuestion(null);
      setTurnsByFamily((prev) => ({
        ...prev,
        [variables.familyId]: [
          ...(prev[variables.familyId] ?? []),
          {
            id: `turn-${Date.now()}`,
            question: variables.question,
            error: err instanceof Error ? err.message : "Could not get an answer from the assistant.",
          },
        ],
      }));
    },
  });

  function sendQuestion(question: string) {
    const trimmed = question.trim();
    if (!selectedFamily || !trimmed || askMutation.isPending) return;
    setPendingQuestion(trimmed);
    askMutation.mutate({
      familyId: selectedFamily.id,
      question: trimmed,
      history: getSessionHistory(selectedFamily.id),
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendQuestion(questionInput);
  }

  function handleRetry(question: string) {
    sendQuestion(question);
  }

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
      setTurnsByFamily((prev) => ({
        ...prev,
        [vars.familyId]: (prev[vars.familyId] ?? []).map((t) =>
          t.id === vars.turnId ? { ...t, createdActivity: created } : t,
        ),
      }));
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
      setTurnsByFamily((prev) => ({
        ...prev,
        [vars.familyId]: (prev[vars.familyId] ?? []).map((t) =>
          t.id === vars.turnId
            ? { ...t, confirmedTasks: { ...(t.confirmedTasks ?? {}), [vars.recIndex]: saved } }
            : t,
        ),
      }));
    },
  });

  if (familiesQuery.isPending) {
    return (
      <div className="status-banner status-info">
        <Loader2 size={16} className="spin" /> Loading your families...
      </div>
    );
  }

  if (!selectedFamily) {
    return (
      <div className="future-page">
        <div className="future-icon"><UsersRound size={25} /></div>
        <span className="eyebrow"><span className="eyebrow-line" /> NO FAMILY YET</span>
        <h1>Join or create a family first</h1>
        <p>The Family AI Assistant answers questions grounded in your family&apos;s conversations.</p>
        <div className="form-actions">
          <Link to="/families/new" className="button button-dark">Create a family</Link>
          <Link to="/join" className="button button-outline">Join with invite</Link>
        </div>
      </div>
    );
  }

  const turns = turnsByFamily[selectedFamily.id] ?? [];

  return (
    <div className="assistant-page">
      <header className="catchup-hero">
        <div className="catchup-hero-top">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> SARVAM AI · GROUNDED Q&amp;A</div>
            <h1>Family AI Assistant</h1>
            <p>
              Ask natural-language questions about your family&apos;s plans, decisions, and
              conversations in <strong>{selectedFamily.name}</strong>.
            </p>
          </div>

          <label className="catchup-select-wrap">
            <span>Selected family</span>
            <select
              aria-label="Select family"
              value={selectedFamily.id}
              onChange={(e) => {
                setActiveFamilyId(e.target.value);
                setPendingQuestion(null);
              }}
            >
              {families.map((fam) => (
                <option key={fam.id} value={fam.id}>
                  {fam.name} ({fam.member_count} members)
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="suggested-questions" style={{ marginTop: 16, marginBottom: 0 }}>
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="question-chip"
              onClick={() => setQuestionInput(q)}
            >
              {q}
            </button>
          ))}
        </div>
      </header>

      <section className="panel assistant-chat-panel">
        <div className="assistant-thread">
          {turns.length === 0 && !pendingQuestion ? (
            <div className="chat-empty-state" style={{ padding: "36px 16px" }}>
              <CircleHelp size={28} />
              <strong>Ask anything about {selectedFamily.name}</strong>
              <p>
                Click one of the suggested questions above or type your own question below. Answers
                are grounded strictly in your authorized family messages.
              </p>
            </div>
          ) : (
            turns.map((turn) => (
              <div key={turn.id} className="assistant-turn">
                <div className="assistant-msg-user">
                  <span>{turn.question}</span>
                </div>

                {turn.error ? (
                  <div className="status-banner status-error" role="alert">
                    <AlertCircle size={15} />
                    <span>{turn.error}</span>
                    <button
                      type="button"
                      className="button button-outline retry-btn"
                      onClick={() => handleRetry(turn.question)}
                    >
                      <RefreshCw size={12} /> Retry
                    </button>
                  </div>
                ) : turn.result ? (
                  <div className="assistant-msg-ai">
                    <div className="assistant-ai-head">
                      <Bot size={15} aria-hidden="true" />
                      <span>Family AI Assistant · {turn.result.family_name}</span>
                    </div>
                    <p>{sanitizeAssistantText(turn.result.reply)}</p>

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
                        <div className="proposal-card">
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
                                    [selectedFamily.id]: (prev[selectedFamily.id] ?? []).map((t) =>
                                      t.id === turn.id ? { ...t, proposalDismissed: true } : t,
                                    ),
                                  }))
                                }
                              >
                                Dismiss
                              </button>
                              {(["quick_game", "bonding_game", "group_challenge"].includes(actProp.activity_type ?? "") ||
                                /who knows/i.test(actProp.title)) && (
                                <Link to="/games" className="button button-outline">
                                  Play Live Game →
                                </Link>
                              )}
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
                          <div key={draftKey} className="proposal-card">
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
                                      [selectedFamily.id]: (prev[selectedFamily.id] ?? []).map((t) =>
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
                            onClick={() => sendQuestion(fq)}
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
              </div>
            ))
          )}

          {pendingQuestion && (
            <div className="assistant-turn">
              <div className="assistant-msg-user">
                <span>{pendingQuestion}</span>
              </div>
              <div className="status-banner status-info" role="status" aria-live="polite">
                <Loader2 size={15} className="spin" /> Searching {selectedFamily.name} conversations...
              </div>
            </div>
          )}
        </div>

        <form className="chat-composer" onSubmit={handleSubmit}>
          <input
            type="text"
            className="chat-composer-input"
            aria-label="Ask a question about your family"
            placeholder={`Ask about ${selectedFamily.name}...`}
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            disabled={askMutation.isPending}
          />
          <button
            type="submit"
            className="button button-dark chat-send-btn"
            disabled={askMutation.isPending || !questionInput.trim()}
          >
            {askMutation.isPending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
            <span>Ask</span>
          </button>
        </form>
      </section>
    </div>
  );
}
