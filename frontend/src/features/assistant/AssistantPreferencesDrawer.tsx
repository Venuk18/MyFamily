import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, SlidersHorizontal, X } from "lucide-react";
import { getExperiencePreferences, updateExperiencePreferences } from "../../lib/api";

type AssistantPreferencesDrawerProps = {
  familyId: string;
  familyName: string;
  onClose: () => void;
};

function parseCsv(val: string): string[] {
  return val
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function AssistantPreferencesDrawer({
  familyId,
  familyName,
  onClose,
}: AssistantPreferencesDrawerProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLButtonElement>("button")?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]',
      ));
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1]?.focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0]?.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  const queryClient = useQueryClient();
  const prefsQuery = useQuery({
    queryKey: ["assistant-preferences", familyId],
    queryFn: () => getExperiencePreferences(familyId),
  });

  const [interests, setInterests] = useState("");
  const [favoriteGames, setFavoriteGames] = useState("");
  const [favoriteActivities, setFavoriteActivities] = useState("");
  const [communicationStyle, setCommunicationStyle] = useState<"warm" | "playful" | "concise">("warm");
  const [duration, setDuration] = useState(20);
  const [participationMode, setParticipationMode] = useState<"in_person" | "remote" | "hybrid">("hybrid");
  const [proactiveEnabled, setProactiveEnabled] = useState(false);
  const [frequency, setFrequency] = useState<"low" | "balanced" | "frequent">("balanced");
  const [quietStart, setQuietStart] = useState("");
  const [quietEnd, setQuietEnd] = useState("");
  const [cooldownHours, setCooldownHours] = useState(24);
  const [maxDaily, setMaxDaily] = useState(1);
  const [maxWeekly, setMaxWeekly] = useState(4);
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!prefsQuery.data) return;
    const p = prefsQuery.data;
    setInterests((p.interests ?? []).join(", "));
    setFavoriteGames((p.favorite_games ?? []).join(", "));
    setFavoriteActivities((p.favorite_activities ?? []).join(", "));
    setCommunicationStyle(p.communication_style ?? "warm");
    setDuration(p.preferred_duration_minutes ?? 20);
    setParticipationMode(p.participation_mode ?? "hybrid");
    setProactiveEnabled(Boolean(p.proactive_enabled));
    setFrequency(p.suggestion_frequency ?? "balanced");
    setQuietStart(p.quiet_hours_start ?? "");
    setQuietEnd(p.quiet_hours_end ?? "");
    setCooldownHours(p.cooldown_hours ?? 24);
    setMaxDaily(p.max_daily_proactive ?? 1);
    setMaxWeekly(p.max_weekly_proactive ?? 4);
    if (p.timezone) setTimezone(p.timezone);
  }, [prefsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateExperiencePreferences({
        family_id: familyId,
        interests: parseCsv(interests),
        favorite_games: parseCsv(favoriteGames),
        favorite_activities: parseCsv(favoriteActivities),
        communication_style: communicationStyle,
        preferred_duration_minutes: duration,
        participation_mode: participationMode,
        proactive_enabled: proactiveEnabled,
        suggestion_frequency: frequency,
        quiet_hours_start: quietStart.trim() || null,
        quiet_hours_end: quietEnd.trim() || null,
        cooldown_hours: cooldownHours,
        max_daily_proactive: maxDaily,
        max_weekly_proactive: maxWeekly,
        timezone: timezone.trim() || "UTC",
      }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["assistant-preferences", familyId], updated);
      await queryClient.invalidateQueries({ queryKey: ["proactive-suggestion", familyId] });
      setSavedMsg("Preferences saved.");
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavedMsg(null);
    saveMutation.mutate();
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Experience preferences">
      <div ref={dialogRef} className="panel modal-card" style={{ width: "min(540px, 100%)", maxHeight: "88dvh", overflowY: "auto" }}>
        <div className="panel-heading">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <h3>Experience Preferences · {familyName}</h3>
          </div>
          <button type="button" className="icon-button" aria-label="Close preferences" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {prefsQuery.isPending ? (
          <div className="status-banner status-info" style={{ marginTop: 12 }}>
            <Loader2 size={14} className="spin" aria-hidden="true" /> Loading preferences...
          </div>
        ) : prefsQuery.isError ? (
          <div className="status-banner status-error" role="alert" style={{ marginTop: 12 }}>
            {prefsQuery.error instanceof Error ? prefsQuery.error.message : "Could not load preferences."}
          </div>
        ) : (
          <form className="auth-form" style={{ marginTop: 12 }} onSubmit={handleSubmit}>
            {savedMsg && (
              <div className="status-banner status-success" role="status">
                <Check size={14} aria-hidden="true" /> {savedMsg}
              </div>
            )}
            {saveMutation.isError && (
              <div className="status-banner status-error" role="alert">
                {saveMutation.error instanceof Error ? saveMutation.error.message : "Could not save preferences."}
              </div>
            )}

            <label className="field">
              <span>Interests (comma-separated)</span>
              <input
                type="text"
                placeholder="e.g. cooking, trivia, travel, board games"
                value={interests}
                onChange={(e) => setInterests(e.target.value)}
              />
            </label>

            <div className="form-row-2">
              <label className="field">
                <span>Favorite games</span>
                <input
                  type="text"
                  placeholder="e.g. Who Knows the Group Best?"
                  value={favoriteGames}
                  onChange={(e) => setFavoriteGames(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Favorite activities</span>
                <input
                  type="text"
                  placeholder="e.g. Memory quizzes, Picnic"
                  value={favoriteActivities}
                  onChange={(e) => setFavoriteActivities(e.target.value)}
                />
              </label>
            </div>

            <div className="form-row-2">
              <label className="field">
                <span>Preferred duration</span>
                <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  <option value={10}>10 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={20}>20 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                </select>
              </label>
              <label className="field">
                <span>Participation mode</span>
                <select
                  value={participationMode}
                  onChange={(e) => setParticipationMode(e.target.value as "in_person" | "remote" | "hybrid")}
                >
                  <option value="hybrid">Hybrid</option>
                  <option value="in_person">In-person</option>
                  <option value="remote">Remote</option>
                </select>
              </label>
            </div>

            <div className="form-row-2">
              <label className="field">
                <span>Assistant tone</span>
                <select
                  value={communicationStyle}
                  onChange={(e) => setCommunicationStyle(e.target.value as "warm" | "playful" | "concise")}
                >
                  <option value="warm">Warm</option>
                  <option value="playful">Playful</option>
                  <option value="concise">Concise</option>
                </select>
              </label>
              <label className="field">
                <span>Suggestion frequency</span>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as "low" | "balanced" | "frequent")}
                >
                  <option value="low">Low</option>
                  <option value="balanced">Balanced</option>
                  <option value="frequent">Frequent</option>
                </select>
              </label>
            </div>

            <label className="participant-check-item" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={proactiveEnabled}
                onChange={(e) => setProactiveEnabled(e.target.checked)}
              />
              <span>Enable opt-in proactive experience suggestions</span>
            </label>

            <div className="form-row-2">
              <label className="field">
                <span>Quiet hours start (HH:MM)</span>
                <input
                  type="time"
                  value={quietStart}
                  onChange={(e) => setQuietStart(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Quiet hours end (HH:MM)</span>
                <input
                  type="time"
                  value={quietEnd}
                  onChange={(e) => setQuietEnd(e.target.value)}
                />
              </label>
            </div>

            <div className="form-row-2">
              <label className="field">
                <span>Cooldown (hours)</span>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={cooldownHours}
                  onChange={(e) => setCooldownHours(Math.max(1, Math.min(168, Number(e.target.value) || 24)))}
                />
              </label>
              <label className="field">
                <span>Timezone</span>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
              </label>
            </div>

            <div className="form-row-2">
              <label className="field">
                <span>Max daily messages</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxDaily}
                  onChange={(e) => setMaxDaily(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                />
              </label>
              <label className="field">
                <span>Max weekly messages</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={maxWeekly}
                  onChange={(e) => setMaxWeekly(Math.max(1, Math.min(30, Number(e.target.value) || 4)))}
                />
              </label>
            </div>

            <button type="submit" className="button button-dark" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              {saveMutation.isPending ? "Saving..." : "Save Preferences"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
