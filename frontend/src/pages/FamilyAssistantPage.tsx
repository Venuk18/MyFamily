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
  RefreshCw,
  Send,
  UsersRound,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { askFamilyAssistant, createFamilyActivity, listFamilies } from "../lib/api";
import type { ActivityProposal, ActivityRecord, AssistantChatResult } from "../lib/api";
import { useUiStore } from "../uiStore";

const SUGGESTED_QUESTIONS = [
  "What are our latest family plans?",
  "What did we discuss yesterday?",
  "Summarize recent family conversations.",
  "Did anyone volunteer for a task?",
];

type AssistantTurn = {
  id: string;
  question: string;
  result?: AssistantChatResult;
  error?: string;
  createdActivity?: ActivityRecord;
  proposalDismissed?: boolean;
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

  useEffect(() => {
    if (selectedFamily && selectedFamily.id !== activeFamilyId) {
      setActiveFamilyId(selectedFamily.id);
    }
  }, [selectedFamily, activeFamilyId, setActiveFamilyId]);

  const askMutation = useMutation({
    mutationFn: ({ familyId, question }: { familyId: string; question: string }) =>
      askFamilyAssistant(familyId, question),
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = questionInput.trim();
    if (!selectedFamily || !trimmed || askMutation.isPending) return;
    setPendingQuestion(trimmed);
    askMutation.mutate({ familyId: selectedFamily.id, question: trimmed });
  }

  function handleRetry(question: string) {
    if (!selectedFamily || askMutation.isPending) return;
    setPendingQuestion(question);
    askMutation.mutate({ familyId: selectedFamily.id, question });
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
    }) =>
      createFamilyActivity({
        family_id: familyId,
        title: proposal.title,
        description: proposal.description,
        category: proposal.category,
        activity_date: proposal.activity_date!,
        start_time: proposal.start_time ?? null,
        end_time: proposal.end_time ?? null,
        location: proposal.location ?? null,
        status: "proposed",
        participant_ids: proposal.suggested_participant_ids,
        idempotency_key: turnId,
      }),
    onSuccess: (created, vars) => {
      setTurnsByFamily((prev) => ({
        ...prev,
        [vars.familyId]: (prev[vars.familyId] ?? []).map((t) =>
          t.id === vars.turnId ? { ...t, createdActivity: created } : t,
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
                      <Bot size={15} />
                      <span>Family AI Assistant · {turn.result.family_name}</span>
                    </div>
                    <p>{turn.result.reply}</p>

                    {turn.result.activity_proposal && !turn.proposalDismissed && (
                      <div className="proposal-card">
                        <div className="proposal-card-head">
                          <CalendarPlus size={15} />
                          <strong>Proposed Activity: {turn.result.activity_proposal.title}</strong>
                        </div>
                        <div className="activity-meta-list">
                          <span>Date: {turn.result.activity_proposal.activity_date ?? "Needs date"}</span>
                          {turn.result.activity_proposal.start_time && (
                            <span>Time: {turn.result.activity_proposal.start_time}</span>
                          )}
                          {turn.result.activity_proposal.location && (
                            <span>Location: {turn.result.activity_proposal.location}</span>
                          )}
                        </div>
                        {turn.createdActivity ? (
                          <div className="status-banner status-success" style={{ marginTop: 8, marginBottom: 0 }}>
                            <Check size={14} /> Created &quot;{turn.createdActivity.title}&quot;.{" "}
                            <Link to="/activities" className="text-link">View in Activities →</Link>
                          </div>
                        ) : turn.result.activity_proposal.ready_to_confirm &&
                          turn.result.activity_proposal.activity_date ? (
                          <div className="form-actions" style={{ marginTop: 8 }}>
                            <button
                              type="button"
                              className="button button-dark"
                              disabled={confirmActivityMutation.isPending}
                              onClick={() =>
                                confirmActivityMutation.mutate({
                                  turnId: turn.id,
                                  familyId: turn.result!.family_id,
                                  proposal: turn.result!.activity_proposal!,
                                })
                              }
                            >
                              {confirmActivityMutation.isPending ? (
                                <Loader2 size={14} className="spin" />
                              ) : (
                                <Check size={14} />
                              )}
                              Confirm &amp; Create Activity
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
                          </div>
                        ) : (
                          <p className="muted-copy" style={{ marginTop: 6 }}>
                            Provide the missing details ({turn.result.activity_proposal.missing_fields.join(", ") || "date"}) to confirm creation.
                          </p>
                        )}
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
                            <Megaphone size={11} />
                            <span>
                              {src.sender_name} ({src.conversation_title}): “{src.snippet}”
                            </span>
                            <ArrowUpRight size={11} />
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
