import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Check, Loader2, Lock, Plus, Trash2, Users, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import {
  closeFamilyPoll,
  createFamilyPoll,
  listFamilyPolls,
  voteFamilyPoll,
} from "../lib/api";
import type { FamilyPollRecord } from "../lib/api";
import { supabase } from "../lib/supabase";

type PollsPanelProps = {
  familyId: string;
  familyName?: string;
  draftPoll?: { question: string; options: string[]; occasionKey?: string | null } | null;
  onClearDraft?: () => void;
};

export function PollsPanel({ familyId, familyName, draftPoll, onClearDraft }: PollsPanelProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [showCreator, setShowCreator] = useState(Boolean(draftPoll));
  const [question, setQuestion] = useState(draftPoll?.question ?? "");
  const [options, setOptions] = useState<string[]>(
    draftPoll?.options?.length ? draftPoll.options : ["", ""],
  );
  const [occasionKey, setOccasionKey] = useState<string | null>(draftPoll?.occasionKey ?? null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (draftPoll) {
      setQuestion(draftPoll.question);
      setOptions(draftPoll.options.length >= 2 ? draftPoll.options : [...draftPoll.options, ""]);
      setOccasionKey(draftPoll.occasionKey ?? null);
      setShowCreator(true);
      setFeedback(null);
    }
  }, [draftPoll]);

  const pollsQuery = useQuery({
    queryKey: ["family-polls", familyId],
    queryFn: () => listFamilyPolls(familyId),
    enabled: Boolean(familyId),
    retry: false,
  });

  useEffect(() => {
    if (!supabase || !familyId) return;
    const ch = supabase
      .channel(`family-polls-${familyId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "family_polls", filter: `family_id=eq.${familyId}` },
        () => queryClient.invalidateQueries({ queryKey: ["family-polls", familyId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "family_poll_votes" },
        () => queryClient.invalidateQueries({ queryKey: ["family-polls", familyId] }),
      )
      .subscribe();
    return () => {
      supabase?.removeChannel(ch);
    };
  }, [familyId, queryClient]);

  const createMutation = useMutation({
    mutationFn: () =>
      createFamilyPoll({
        family_id: familyId,
        question: question.trim(),
        options: options.map((o) => o.trim()).filter(Boolean),
        occasion_key: occasionKey,
        confirmed: true,
      }),
    onSuccess: (created) => {
      queryClient.setQueryData<FamilyPollRecord[]>(["family-polls", familyId], (old) => [
        created,
        ...(old ?? []),
      ]);
      setFeedback({ type: "success", text: `Poll "${created.question}" published to ${familyName || "your group"}!` });
      setShowCreator(false);
      setQuestion("");
      setOptions(["", ""]);
      setOccasionKey(null);
      onClearDraft?.();
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not publish poll.",
      });
    },
  });

  const voteMutation = useMutation({
    mutationFn: ({ pollId, optionId }: { pollId: string; optionId: string }) =>
      voteFamilyPoll(pollId, optionId),
    onSuccess: (updated) => {
      queryClient.setQueryData<FamilyPollRecord[]>(["family-polls", familyId], (old) =>
        (old ?? []).map((p) => (p.id === updated.id ? updated : p)),
      );
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not save your vote.",
      });
    },
  });

  const closeMutation = useMutation({
    mutationFn: (pollId: string) => closeFamilyPoll(pollId),
    onSuccess: (updated) => {
      queryClient.setQueryData<FamilyPollRecord[]>(["family-polls", familyId], (old) =>
        (old ?? []).map((p) => (p.id === updated.id ? updated : p)),
      );
    },
  });

  const cleanOptionCount = options.filter((o) => o.trim()).length;
  const polls = pollsQuery.data ?? [];

  return (
    <section className="panel mf-polls-panel" aria-label="Family polls">
      <div className="panel-heading">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <BarChart3 size={17} className="accent-icon" aria-hidden="true" />
          <h3>Family Polls</h3>
        </div>
        <button
          type="button"
          className="button button-outline"
          style={{ minHeight: 32, fontSize: 12, padding: "0 12px" }}
          onClick={() => {
            setShowCreator((prev) => !prev);
            if (showCreator) onClearDraft?.();
          }}
        >
          {showCreator ? <X size={14} /> : <Plus size={14} />}
          {showCreator ? "Cancel" : "Create Poll"}
        </button>
      </div>

      {feedback && (
        <div
          className={`status-banner ${feedback.type === "error" ? "status-error" : "status-success"}`}
          role={feedback.type === "error" ? "alert" : "status"}
          style={{ marginTop: 10 }}
        >
          {feedback.text}
        </div>
      )}

      {showCreator && (
        <div className="mf-poll-creator">
          <p className="mf-poll-helper">
            Review and edit before publishing to <strong>{familyName || "your group"}</strong>. Nothing is posted until you confirm.
          </p>
          <label className="field">
            <span>Poll question</span>
            <input
              type="text"
              placeholder="Where should we celebrate New Year?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <div className="mf-poll-options-edit">
            <span>Options (2–8)</span>
            {options.map((opt, idx) => (
              <div key={idx} className="mf-poll-opt-input-row">
                <input
                  type="text"
                  aria-label={`Poll option ${idx + 1}`}
                  placeholder={`Option ${idx + 1}`}
                  value={opt}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove option ${idx + 1}`}
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
            {options.length < 8 && (
              <button
                type="button"
                className="text-link"
                style={{ background: "none", border: 0, cursor: "pointer", padding: 0, fontSize: 12.5, textAlign: "left" }}
                onClick={() => setOptions((prev) => [...prev, ""])}
              >
                + Add another option
              </button>
            )}
          </div>
          <button
            type="button"
            className="button button-dark"
            disabled={createMutation.isPending || question.trim().length < 3 || cleanOptionCount < 2}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
            Confirm &amp; Publish Poll
          </button>
        </div>
      )}

      {pollsQuery.isPending ? (
        <p className="muted-copy" style={{ marginTop: 10 }}>Loading polls...</p>
      ) : pollsQuery.isError ? (
        <p className="muted-copy" style={{ marginTop: 10 }}>
          {pollsQuery.error instanceof Error ? pollsQuery.error.message : "Could not load polls."}
        </p>
      ) : polls.length === 0 ? (
        <p className="muted-copy" style={{ marginTop: 10 }}>
          No polls yet. Create a poll for a celebration, dinner plan, or weekend outing!
        </p>
      ) : (
        <div className="mf-poll-list">
          {polls.map((poll) => (
            <article key={poll.id} className="mf-poll-card">
              <div className="mf-poll-card-head">
                <div>
                  <strong>{poll.question}</strong>
                  <small>
                    By {poll.creator_name} ·{" "}
                    <Users size={11} style={{ verticalAlign: "-1px" }} aria-hidden="true" />{" "}
                    {poll.total_participants} {poll.total_participants === 1 ? "vote" : "votes"}
                  </small>
                </div>
                {poll.status === "closed" ? (
                  <span className="mf-poll-badge closed">
                    <Lock size={11} aria-hidden="true" /> Closed
                  </span>
                ) : poll.created_by === user?.id ? (
                  <button
                    type="button"
                    className="mf-poll-close-btn"
                    disabled={closeMutation.isPending}
                    onClick={() => closeMutation.mutate(poll.id)}
                  >
                    Close poll
                  </button>
                ) : (
                  <span className="mf-poll-badge active">Live</span>
                )}
              </div>

              <div className="mf-poll-choices">
                {poll.options.map((opt) => {
                  const isMine = poll.my_option_id === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`mf-poll-choice ${isMine ? "is-mine" : ""}`}
                      disabled={poll.status !== "active" || voteMutation.isPending}
                      onClick={() => voteMutation.mutate({ pollId: poll.id, optionId: opt.id })}
                    >
                      <span
                        className="mf-poll-bar"
                        style={{ width: `${opt.percentage}%` }}
                        aria-hidden="true"
                      />
                      <span className="mf-poll-choice-content">
                        <span className="mf-poll-choice-label">
                          {isMine && <Check size={13} aria-hidden="true" />}
                          {opt.label}
                        </span>
                        <span className="mf-poll-choice-stat">
                          {opt.vote_count} ({opt.percentage}%)
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {poll.status === "active" && poll.my_option_id && (
                <p className="mf-poll-hint">Tap another option anytime to change your vote.</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
