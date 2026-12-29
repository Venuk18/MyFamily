import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  BellOff,
  CalendarPlus,
  Clock,
  Heart,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { CompanionOrb } from "./CompanionOrb";
import {
  createFamilyOccasion,
  deleteFamilyOccasion,
  getUpcomingOccasions,
  recordOccasionReminderAction,
} from "../lib/api";
import type { UpcomingOccasion } from "../lib/api";

type OccasionsPanelProps = {
  familyId: string;
  language?: string;
  onCreatePollFromOccasion?: (poll: {
    question: string;
    options: string[];
    occasionKey: string;
  }) => void;
};

export function OccasionsPanel({
  familyId,
  language,
  onCreatePollFromOccasion,
}: OccasionsPanelProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState("");
  const [occType, setOccType] = useState<"birthday" | "anniversary" | "custom">("birthday");
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [day, setDay] = useState(new Date().getDate());
  const [wishCopiedKey, setWishCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const occQuery = useQuery({
    queryKey: ["upcoming-occasions", familyId, language],
    queryFn: () => getUpcomingOccasions(familyId, { daysAhead: 60, language }),
    enabled: Boolean(familyId),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const actionMutation = useMutation({
    mutationFn: (payload: {
      occasion: UpcomingOccasion;
      action: "remind_later" | "dismissed" | "acted";
    }) =>
      recordOccasionReminderAction({
        family_id: familyId,
        occasion_key: payload.occasion.occasion_key,
        reminder_offset_days: payload.occasion.reminder_offset_days,
        action: payload.action,
        snooze_hours: 24,
      }),
    onSuccess: async (_, vars) => {
      if (vars.action === "remind_later") setNotice(`Okay! I'll remind you later about ${vars.occasion.title}.`);
      await queryClient.invalidateQueries({ queryKey: ["upcoming-occasions", familyId] });
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : "Could not save reminder action.");
    },
  });

  const addMutation = useMutation({
    mutationFn: () =>
      createFamilyOccasion({
        family_id: familyId,
        title: title.trim(),
        occasion_type: occType,
        month,
        day,
        reminder_days: [7, 1, 0],
      }),
    onSuccess: async () => {
      setShowAdd(false);
      setTitle("");
      setNotice("Special date saved! I'll remind your family 7 days before, 1 day before, and on the day.");
      await queryClient.invalidateQueries({ queryKey: ["upcoming-occasions", familyId] });
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : "Could not save occasion.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (occasionId: string) => deleteFamilyOccasion(occasionId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["upcoming-occasions", familyId] });
    },
  });

  const visibleOccasions = (occQuery.data?.occasions ?? []).filter(
    (o) => o.reminder_status !== "dismissed" && o.reminder_status !== "snoozed",
  );

  async function handleCopyWish(occ: UpcomingOccasion) {
    try {
      await navigator.clipboard?.writeText(occ.wish_text);
      setWishCopiedKey(occ.occasion_key);
      setTimeout(() => setWishCopiedKey((k) => (k === occ.occasion_key ? null : k)), 2200);
    } catch {
      navigate("/chat");
    }
  }

  return (
    <section className="panel mf-occasions-panel" aria-label="Upcoming festivals and occasions">
      <div className="panel-heading">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <CompanionOrb state="idle" size="md" label="Festival companion" />
          <div>
            <h3>Festivals &amp; Family Occasions</h3>
            <small className="muted-copy">
              {occQuery.data?.quiet_hours_active
                ? "Quiet hours active — reminders paused right now"
                : occQuery.data?.opted_out
                  ? "Occasion notifications opted out"
                  : "Proactive reminders with polls, plans & wishes"}
            </small>
          </div>
        </div>
        <button
          type="button"
          className="button button-outline"
          style={{ minHeight: 32, fontSize: 12, padding: "0 12px" }}
          onClick={() => setShowAdd((s) => !s)}
        >
          {showAdd ? <X size={14} /> : <Plus size={14} />}
          {showAdd ? "Cancel" : "Add Date"}
        </button>
      </div>

      {notice && (
        <div className="status-banner status-info" role="status" style={{ marginTop: 10 }}>
          <span>{notice}</span>
          <button type="button" className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      {showAdd && (
        <form
          className="mf-occasion-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            addMutation.mutate();
          }}
        >
          <input
            type="text"
            placeholder="e.g. Grandma's Birthday, Parents' Anniversary"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <select value={occType} onChange={(e) => setOccType(e.target.value as "birthday" | "anniversary" | "custom")}>
            <option value="birthday">Birthday</option>
            <option value="anniversary">Anniversary</option>
            <option value="custom">Special Day</option>
          </select>
          <select aria-label="Month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
          <input
            type="number"
            aria-label="Day"
            min={1}
            max={31}
            value={day}
            onChange={(e) => setDay(Number(e.target.value))}
            style={{ width: 68 }}
          />
          <button type="submit" className="button button-dark" disabled={addMutation.isPending || !title.trim()}>
            {addMutation.isPending ? <Loader2 size={14} className="spin" /> : "Save"}
          </button>
        </form>
      )}

      {occQuery.isPending ? (
        <p className="muted-copy" style={{ marginTop: 12 }}>Checking upcoming celebrations...</p>
      ) : visibleOccasions.length === 0 ? (
        <p className="muted-copy" style={{ marginTop: 12 }}>
          No upcoming festivals or family dates in the next 60 days. Add birthdays or anniversaries anytime!
        </p>
      ) : (
        <div className="mf-occasion-list">
          {visibleOccasions.slice(0, 4).map((occ) => {
            const countdown =
              occ.days_until === 0
                ? "Today!"
                : occ.days_until === 1
                  ? "Tomorrow"
                  : `In ${occ.days_until} days`;
            return (
              <article
                key={occ.occasion_key}
                className="mf-occasion-card"
                style={{ borderLeftColor: occ.accent }}
              >
                <div className="mf-occasion-top">
                  <span className="mf-occasion-emoji" aria-hidden="true">{occ.emoji}</span>
                  <div className="mf-occasion-title-copy">
                    <strong>{occ.title}</strong>
                    <small>{countdown} · {occ.date}</small>
                  </div>
                  {occ.is_user_defined && occ.occasion_id && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Delete ${occ.title}`}
                      onClick={() => deleteMutation.mutate(occ.occasion_id!)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <p className="mf-occasion-greeting">{occ.greeting}</p>

                <div className="mf-occasion-actions">
                  {onCreatePollFromOccasion && (
                    <button
                      type="button"
                      className="mf-occ-btn primary"
                      onClick={() =>
                        onCreatePollFromOccasion({
                          question: occ.suggested_poll.question,
                          options: occ.suggested_poll.options,
                          occasionKey: occ.occasion_key,
                        })
                      }
                    >
                      <BarChart3 size={13} aria-hidden="true" /> Create a celebration poll
                    </button>
                  )}
                  <button
                    type="button"
                    className="mf-occ-btn"
                    onClick={() => navigate("/assistant")}
                  >
                    <Sparkles size={13} aria-hidden="true" /> Suggest family plans
                  </button>
                  <button
                    type="button"
                    className="mf-occ-btn"
                    onClick={() => navigate("/activities")}
                  >
                    <CalendarPlus size={13} aria-hidden="true" /> Schedule a gathering
                  </button>
                  <button
                    type="button"
                    className="mf-occ-btn"
                    onClick={() => void handleCopyWish(occ)}
                  >
                    <Heart size={13} aria-hidden="true" />{" "}
                    {wishCopiedKey === occ.occasion_key ? "Wishes copied!" : "Send wishes"}
                  </button>
                  <button
                    type="button"
                    className="mf-occ-btn subtle"
                    disabled={actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ occasion: occ, action: "remind_later" })}
                  >
                    <Clock size={12} aria-hidden="true" /> Remind me later
                  </button>
                  <button
                    type="button"
                    className="mf-occ-btn subtle"
                    disabled={actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ occasion: occ, action: "dismissed" })}
                  >
                    <BellOff size={12} aria-hidden="true" /> Dismiss
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
