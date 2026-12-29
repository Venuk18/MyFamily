import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Check,
  Clock3,
  Loader2,
  MapPin,
  Play,
  Plus,
  Search,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ActivityPreview } from "../features/activities/ActivityPreview";
import { ActivityPollPanel } from "../features/activities/ActivityPollPanel";
import { useAuth } from "../context/AuthContext";
import {
  DISCOVERY_CATEGORIES,
  matchesDiscoveryCategory,
  parseActivityDescription,
} from "../features/activities/activityMetadata";
import type { DiscoveryCategory } from "../features/activities/activityMetadata";
import {
  addActivityContribution,
  cancelFamilyActivity,
  completeFamilyActivity,
  createFamilyActivity,
  inviteActivityParticipants,
  listActivityContributions,
  listFamilies,
  listFamilyActivities,
  listFamilyMembers,
  respondToActivityInvitation,
  updateFamilyActivity,
} from "../lib/api";
import type { ActivityCategory, ActivityContributionType, ActivityRecord, ParticipationPolicy } from "../lib/api";
import { supabase } from "../lib/supabase";
import { PageSkeleton } from "../components/Skeleton";
import { useUiStore } from "../uiStore";

const CATEGORIES: { value: ActivityCategory; label: string }[] = [
  { value: "dinner", label: "Family Dinner" },
  { value: "birthday", label: "Birthday" },
  { value: "outing", label: "Weekend Outing" },
  { value: "trip", label: "Trip / Vacation" },
  { value: "celebration", label: "Celebration" },
  { value: "meeting", label: "Family Meeting" },
  { value: "picnic", label: "Picnic" },
  { value: "general", label: "Quick Game / General" },
];

export function ActivitiesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);
  const setActiveFamilyId = useUiStore((s) => s.setActiveFamilyId);

  const [showCreate, setShowCreate] = useState(false);
  const [selectedActivity, setSelectedActivity] = useState<ActivityRecord | null>(null);
  const [inviteModalActivity, setInviteModalActivity] = useState<ActivityRecord | null>(null);
  const [inviteSelectionIds, setInviteSelectionIds] = useState<string[]>([]);
  const [contributionType, setContributionType] = useState<ActivityContributionType>("idea");
  const [contributionText, setContributionText] = useState("");
  const [lastCreatedActivity, setLastCreatedActivity] = useState<ActivityRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [discoveryFilter, setDiscoveryFilter] = useState<DiscoveryCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Create form state
  const [timingMode, setTimingMode] = useState<"later" | "now">("later");
  const [participationPolicy, setParticipationPolicy] = useState<ParticipationPolicy>("open");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ActivityCategory>("dinner");
  const [activityDate, setActivityDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
  const [formKey, setFormKey] = useState(() => `act-${Date.now()}`);

  const familiesQuery = useQuery({ queryKey: ["families"], queryFn: listFamilies });
  const families = familiesQuery.data ?? [];
  const selectedFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;
  const familyId = selectedFamily?.id ?? null;

  useEffect(() => {
    if (selectedFamily && selectedFamily.id !== activeFamilyId) {
      setActiveFamilyId(selectedFamily.id);
    }
  }, [selectedFamily, activeFamilyId, setActiveFamilyId]);

  const activitiesQuery = useQuery({
    queryKey: ["family-activities", familyId],
    queryFn: () => listFamilyActivities(familyId!),
    enabled: Boolean(familyId),
  });

  const membersQuery = useQuery({
    queryKey: ["family-members", familyId],
    queryFn: () => listFamilyMembers(familyId!),
    enabled: Boolean(familyId),
  });

  // Supabase Realtime updates scoped to the selected family
  useEffect(() => {
    if (!supabase || !familyId) return;

    const channel = supabase
      .channel(`activities-live-${familyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "family_activities",
          filter: `family_id=eq.${familyId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "family_activity_participants",
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [familyId, queryClient]);

  const createMutation = useMutation({
    mutationFn: () => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const effectiveDate = timingMode === "now" ? activityDate || todayIso : activityDate;
      return createFamilyActivity({
        family_id: familyId!,
        title: title.trim(),
        category,
        activity_date: effectiveDate,
        start_time: startTime || null,
        end_time: endTime || null,
        location: location.trim() || null,
        description: description.trim(),
        status: timingMode === "now" ? "confirmed" : "proposed",
        participation_policy: participationPolicy,
        participant_ids: selectedParticipantIds,
        idempotency_key: formKey,
      });
    },
    onSuccess: async (created) => {
      setShowCreate(false);
      setTimingMode("later");
      setParticipationPolicy("open");
      setTitle("");
      setActivityDate("");
      setStartTime("");
      setEndTime("");
      setLocation("");
      setDescription("");
      setSelectedParticipantIds([]);
      setFormKey(`act-${Date.now()}`);
      setLastCreatedActivity(created);
      setFeedback({ type: "success", text: `Activity "${created.title}" created.` });
      await queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not create activity.",
      });
    },
  });

  const rsvpMutation = useMutation({
    mutationFn: ({ activityId, rsvp }: { activityId: string; rsvp: "accepted" | "maybe" | "declined" }) =>
      respondToActivityInvitation(activityId, rsvp),
    onSuccess: async (updated, vars) => {
      setSelectedActivity((curr) => (curr?.id === updated.id ? updated : curr));
      setFeedback({
        type: "success",
        text: vars.rsvp === "accepted" ? "You're going!" : vars.rsvp === "maybe" ? "Marked as Maybe." : "Your response has been saved.",
      });
      await queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not save response.",
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (activityId: string) => updateFamilyActivity(activityId, { status: "confirmed" }),
    onSuccess: async (updated) => {
      setSelectedActivity(updated);
      setFeedback({ type: "success", text: "Activity marked as confirmed." });
      await queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (activityId: string) => cancelFamilyActivity(activityId),
    onSuccess: async (updated) => {
      setSelectedActivity(updated);
      setFeedback({ type: "success", text: "Activity cancelled." });
      await queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
    },
  });

  const completeMutation = useMutation({
    mutationFn: (activityId: string) => completeFamilyActivity(activityId),
    onSuccess: async (updated) => {
      setSelectedActivity(updated);
      setFeedback({ type: "success", text: "Activity marked as completed!" });
      await queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
    },
  });

  const contributionsQuery = useQuery({
    queryKey: ["activity-contributions", selectedActivity?.id],
    queryFn: () => listActivityContributions(selectedActivity!.id),
    enabled: Boolean(selectedActivity?.id),
  });

  const addContributionMutation = useMutation({
    mutationFn: ({
      activityId,
      type,
      content,
    }: {
      activityId: string;
      type: ActivityContributionType;
      content: string;
    }) =>
      addActivityContribution(activityId, {
        contribution_type: type,
        content,
        option_key: type === "vote" ? content.toLowerCase().slice(0, 60) : null,
      }),
    onSuccess: async () => {
      setContributionText("");
      await queryClient.invalidateQueries({
        queryKey: ["activity-contributions", selectedActivity?.id],
      });
    },
  });

  const inviteMutation = useMutation({
    mutationFn: ({ activityId, ids }: { activityId: string; ids: string[] }) =>
      inviteActivityParticipants(activityId, ids),
    onSuccess: async (updated) => {
      setInviteModalActivity(null);
      setInviteSelectionIds([]);
      setSelectedActivity((curr) => (curr?.id === updated.id ? updated : curr));
      setFeedback({ type: "success", text: "Invitations sent." });
      await queryClient.invalidateQueries({ queryKey: ["family-activities", familyId] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not send invitations.",
      });
    },
  });

  function openInviteModal(act: ActivityRecord) {
    setInviteSelectionIds([]);
    setInviteModalActivity(act);
  }

  function applyTimingMode(mode: "now" | "later") {
    setTimingMode(mode);
    if (mode === "now") {
      const now = new Date();
      setActivityDate(now.toISOString().slice(0, 10));
      setStartTime(now.toTimeString().slice(0, 5));
    }
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    const todayIso = new Date().toISOString().slice(0, 10);
    const resolvedDate = timingMode === "now" ? activityDate || todayIso : activityDate;
    if (!title.trim() || !resolvedDate) {
      setFeedback({ type: "error", text: "Please provide both an activity title and date." });
      return;
    }
    createMutation.mutate();
  }

  function toggleParticipant(uid: string) {
    setSelectedParticipantIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  }

  const activities = activitiesQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const otherMemberIds = useMemo(
    () => members.filter((m) => m.user_id !== user?.id).map((m) => m.user_id),
    [members, user?.id],
  );

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((act) => {
      if (!matchesDiscoveryCategory(act, discoveryFilter)) return false;
      if (!q) return true;
      return `${act.title} ${act.description} ${act.category} ${act.location ?? ""}`.toLowerCase().includes(q);
    });
  }, [activities, discoveryFilter, searchQuery]);

  if (familiesQuery.isPending) {
    return <PageSkeleton cards={3} />;
  }

  if (!selectedFamily) {
    return (
      <div className="future-page">
        <div className="future-icon"><UsersRound size={25} aria-hidden="true" /></div>
        <span className="eyebrow"><span className="eyebrow-line" /> NO FAMILY YET</span>
        <h1>Join or create a family first</h1>
        <p>Create or join a family space to plan gatherings and send invitations.</p>
        <div className="form-actions">
          <Link to="/families/new" className="button button-dark">Create a family</Link>
          <Link to="/join" className="button button-outline">Join with invite</Link>
        </div>
      </div>
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  const myPendingInvitations = activities.filter(
    (act) =>
      act.status !== "cancelled" &&
      act.participants.some((p) => p.user_id === user?.id && p.rsvp_status === "pending"),
  );

  const upcomingActivities = filteredActivities.filter(
    (act) =>
      (act.status === "proposed" || act.status === "confirmed") && act.activity_date >= todayIso,
  );

  const pastOrCancelled = filteredActivities.filter(
    (act) =>
      act.status === "completed" || act.status === "cancelled" || act.activity_date < todayIso,
  );

  const parsedSelected = selectedActivity ? parseActivityDescription(selectedActivity.description) : null;
  const mySelectedRsvp = selectedActivity?.participants.find((p) => p.user_id === user?.id)?.rsvp_status;
  const joinedParticipants = selectedActivity?.participants.filter((p) => p.rsvp_status === "accepted") ?? [];
  const maybeParticipants = selectedActivity?.participants.filter((p) => p.rsvp_status === "maybe") ?? [];
  const pendingParticipants = selectedActivity?.participants.filter((p) => p.rsvp_status === "pending") ?? [];
  const declinedParticipants = selectedActivity?.participants.filter((p) => p.rsvp_status === "declined") ?? [];

  return (
    <div className="activities-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> DISCOVER · PLAY · CONNECT</div>
          <h1>Family Activities</h1>
          <p className="welcome-subtitle">
            Discover games, bonding challenges, and gatherings with {selectedFamily.name}.
          </p>
        </div>
        <div className="form-actions">
          <select
            aria-label="Select family"
            className="role-select"
            style={{ minHeight: 38, padding: "0 10px", fontSize: 12 }}
            value={selectedFamily.id}
            onChange={(e) => setActiveFamilyId(e.target.value)}
          >
            {families.map((fam) => (
              <option key={fam.id} value={fam.id}>
                {fam.name}
              </option>
            ))}
          </select>
          <Link to="/assistant" className="button button-outline">
            <Sparkles size={15} aria-hidden="true" /> Ask AI for Ideas
          </Link>
          <button type="button" className="button button-dark" onClick={() => setShowCreate(true)}>
            <Plus size={16} aria-hidden="true" /> Create Activity
          </button>
        </div>
      </div>

      <section className="panel activity-discovery-bar games-hero-card" aria-label="Discover activities">
        <div className="discovery-chips" role="tablist" aria-label="Activity categories">
          {DISCOVERY_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={discoveryFilter === cat.id}
              className={`question-chip ${discoveryFilter === cat.id ? "discovery-chip-active" : ""}`}
              onClick={() => setDiscoveryFilter(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>
        <div className="discovery-search-wrap">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search activities"
            placeholder="Search games, challenges, or gatherings..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </section>

      {feedback && (
        <div
          className={`status-banner ${feedback.type === "success" ? "status-success" : "status-error"}`}
          role={feedback.type === "error" ? "alert" : "status"}
        >
          <span>{feedback.text}</span>
          {feedback.type === "success" && lastCreatedActivity && lastCreatedActivity.status !== "cancelled" && (
            <button
              type="button"
              className="button button-outline"
              style={{ marginLeft: "auto", padding: "4px 10px", minHeight: 28, fontSize: 12 }}
              onClick={() => openInviteModal(lastCreatedActivity)}
            >
              <UsersRound size={13} aria-hidden="true" /> Invite Members
            </button>
          )}
        </div>
      )}

      {activitiesQuery.isPending ? (
        <div className="status-banner status-info">
          <Loader2 size={15} className="spin" aria-hidden="true" /> Loading activities...
        </div>
      ) : activitiesQuery.isError ? (
        <div className="status-banner status-error" role="alert">
          {activitiesQuery.error instanceof Error
            ? activitiesQuery.error.message
            : "Could not load activities."}
        </div>
      ) : (
        <div className="activities-sections">
          {myPendingInvitations.length > 0 && (
            <section className="panel form-panel">
              <div className="panel-heading">
                <div><h3>My Invitations ({myPendingInvitations.length})</h3></div>
              </div>
              <div className="member-cards">
                {myPendingInvitations.map((act) => {
                  const parsedInv = parseActivityDescription(act.description);
                  return (
                    <div key={act.id} className="member-card-row">
                      <div className="member-card-copy">
                        <strong>{act.title}</strong>
                        {parsedInv.summary && (
                          <span>{parsedInv.summary.slice(0, 90)}{parsedInv.summary.length > 90 ? "…" : ""}</span>
                        )}
                        <span>
                          {act.activity_date}
                          {act.start_time ? ` · ${act.start_time}` : ""}
                          {act.location ? ` · ${act.location}` : parsedInv.mode ? ` · ${parsedInv.mode}` : ""}
                        </span>
                      </div>
                      <div className="form-actions">
                        <button
                          type="button"
                          className="button button-dark"
                          disabled={rsvpMutation.isPending}
                          onClick={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "accepted" })}
                        >
                          <Check size={14} aria-hidden="true" /> Accept
                        </button>
                        <button
                          type="button"
                          className="button button-outline"
                          disabled={rsvpMutation.isPending}
                          onClick={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "maybe" })}
                        >
                          Maybe
                        </button>
                        <button
                          type="button"
                          className="button button-outline"
                          disabled={rsvpMutation.isPending}
                          onClick={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "declined" })}
                        >
                          <X size={14} aria-hidden="true" /> Decline
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="panel form-panel">
            <div className="panel-heading">
              <div><h3>Upcoming Activities ({upcomingActivities.length})</h3></div>
            </div>
            {upcomingActivities.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 12 }}>
                No matching upcoming activities yet. Create one, start a quick game now, or{" "}
                <Link to="/assistant" className="text-link">ask the Family AI Assistant</Link> for ideas!
              </p>
            ) : (
              <div className="activities-grid">
                {upcomingActivities.map((act) => (
                  <ActivityCard
                    key={act.id}
                    activity={act}
                    currentUserId={user?.id}
                    canManage={
                      act.created_by === user?.id ||
                      selectedFamily.role === "owner" ||
                      selectedFamily.role === "admin"
                    }
                    onOpen={() => setSelectedActivity(act)}
                    onJoin={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "accepted" })}
                    onInvite={() => openInviteModal(act)}
                    isRsvpPending={rsvpMutation.isPending}
                  />
                ))}
              </div>
            )}
          </section>

          {pastOrCancelled.length > 0 && (
            <section className="panel form-panel">
              <div className="panel-heading">
                <div><h3>Past &amp; Cancelled ({pastOrCancelled.length})</h3></div>
              </div>
              <div className="activities-grid">
                {pastOrCancelled.map((act) => (
                  <ActivityCard
                    key={act.id}
                    activity={act}
                    currentUserId={user?.id}
                    canManage={
                      act.created_by === user?.id ||
                      selectedFamily.role === "owner" ||
                      selectedFamily.role === "admin"
                    }
                    onOpen={() => setSelectedActivity(act)}
                    onJoin={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "accepted" })}
                    onInvite={() => openInviteModal(act)}
                    isRsvpPending={rsvpMutation.isPending}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create activity">
          <div className="panel modal-card" style={{ width: "min(520px, 100%)" }}>
            <div className="panel-heading">
              <div><h3>Create Family Activity</h3></div>
              <button type="button" className="icon-button" aria-label="Close" onClick={() => setShowCreate(false)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <form className="auth-form" style={{ marginTop: 12 }} onSubmit={handleCreateSubmit}>
              <div className="timing-toggle" role="group" aria-label="Activity timing">
                <button
                  type="button"
                  className={`button ${timingMode === "now" ? "button-dark" : "button-outline"}`}
                  onClick={() => applyTimingMode("now")}
                >
                  <Play size={13} aria-hidden="true" /> Start Now
                </button>
                <button
                  type="button"
                  className={`button ${timingMode === "later" ? "button-dark" : "button-outline"}`}
                  onClick={() => applyTimingMode("later")}
                >
                  <CalendarDays size={13} aria-hidden="true" /> Schedule for Later
                </button>
              </div>

              <label className="field">
                <span>Title</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sunday Family Dinner or 15-Min Trivia"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <div className="form-row-2">
                <label className="field">
                  <span>Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ActivityCategory)}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Date</span>
                  <input
                    type="date"
                    required
                    value={activityDate}
                    onChange={(e) => setActivityDate(e.target.value)}
                  />
                </label>
              </div>

              <div className="form-row-2">
                <label className="field">
                  <span>Start time (optional)</span>
                  <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                </label>
                <label className="field">
                  <span>End time (optional)</span>
                  <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                </label>
              </div>

              <label className="field">
                <span>Location (optional)</span>
                <input
                  type="text"
                  placeholder="e.g. At home or Remote video call"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </label>

              <label className="field">
                <span>Description / Instructions (optional)</span>
                <input
                  type="text"
                  placeholder="Notes, agenda, or game instructions"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <div className="field">
                <span>Who can join?</span>
                <div className="timing-toggle" role="group" aria-label="Participation setting">
                  <button
                    type="button"
                    className={`button ${participationPolicy === "open" ? "button-dark" : "button-outline"}`}
                    onClick={() => setParticipationPolicy("open")}
                  >
                    Open to all group members
                  </button>
                  <button
                    type="button"
                    className={`button ${participationPolicy === "invite_only" ? "button-dark" : "button-outline"}`}
                    onClick={() => setParticipationPolicy("invite_only")}
                  >
                    Invitation only
                  </button>
                </div>
              </div>

              <div className="field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Invite group members</span>
                  {otherMemberIds.length > 0 && (
                    <button
                      type="button"
                      className="text-link"
                      style={{ background: "none", border: 0, cursor: "pointer", fontSize: 12 }}
                      onClick={() =>
                        setSelectedParticipantIds(
                          selectedParticipantIds.length === otherMemberIds.length ? [] : otherMemberIds,
                        )
                      }
                    >
                      {selectedParticipantIds.length === otherMemberIds.length
                        ? "Clear all"
                        : "Invite all group members"}
                    </button>
                  )}
                </div>
                <div className="participant-checklist">
                  {members
                    .filter((m) => m.user_id !== user?.id)
                    .map((m) => (
                      <label key={m.user_id} className="participant-check-item">
                        <input
                          type="checkbox"
                          checked={selectedParticipantIds.includes(m.user_id)}
                          onChange={() => toggleParticipant(m.user_id)}
                        />
                        <span>{m.full_name}</span>
                      </label>
                    ))}
                </div>
              </div>

              <button type="submit" className="button button-dark" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 size={15} className="spin" aria-hidden="true" />
                ) : (
                  <CalendarDays size={15} aria-hidden="true" />
                )}
                {createMutation.isPending ? "Creating..." : "Create Activity"}
              </button>
            </form>
          </div>
        </div>
      )}

      {selectedActivity && parsedSelected && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Activity details">
          <div className="panel modal-card activity-detail-card" style={{ width: "min(560px, 100%)", maxHeight: "88vh", overflowY: "auto" }}>
            <div className="panel-heading">
              <div>
                <h3>{selectedActivity.title}</h3>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close details"
                onClick={() => setSelectedActivity(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="activity-detail-body">
              <div className="activity-meta-list">
                <span className={`role-badge role-${selectedActivity.status === "confirmed" ? "admin" : "owner"}`}>
                  {selectedActivity.status} · {selectedActivity.category}
                </span>
                <span className="role-badge role-member">
                  {(selectedActivity.participation_policy ?? "open") === "invite_only"
                    ? "Invitation only"
                    : "Open to all"}
                </span>
                {parsedSelected.duration && <span className="role-badge role-member">{parsedSelected.duration}</span>}
                {parsedSelected.difficulty && <span className="role-badge role-member">{parsedSelected.difficulty}</span>}
                {parsedSelected.mode && <span className="role-badge role-member">{parsedSelected.mode}</span>}
                {parsedSelected.participantTarget && (
                  <span className="role-badge role-member">{parsedSelected.participantTarget} players</span>
                )}
              </div>

              {parsedSelected.summary && <p style={{ whiteSpace: "pre-wrap" }}>{parsedSelected.summary}</p>}

              <div className="activity-meta-list">
                <span><CalendarDays size={14} aria-hidden="true" /> {selectedActivity.activity_date}</span>
                {selectedActivity.start_time && (
                  <span><Clock3 size={14} aria-hidden="true" /> {selectedActivity.start_time}{selectedActivity.end_time ? ` – ${selectedActivity.end_time}` : ""}</span>
                )}
                {selectedActivity.location && <span><MapPin size={14} aria-hidden="true" /> {selectedActivity.location}</span>}
              </div>

              {parsedSelected.materials.length > 0 && (
                <div>
                  <h4>Materials Required</h4>
                  <p className="muted-copy">{parsedSelected.materials.join(", ")}</p>
                </div>
              )}

              {parsedSelected.instructions.length > 0 && (
                <div>
                  <h4>Instructions</h4>
                  <ol className="proposal-workflow">
                    {parsedSelected.instructions.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {parsedSelected.rules.length > 0 && (
                <div>
                  <h4>Rules</h4>
                  <ul className="proposal-workflow">
                    {parsedSelected.rules.map((rule, i) => (
                      <li key={i}>{rule}</li>
                    ))}
                  </ul>
                </div>
              )}

              {parsedSelected.reason && (
                <p className="muted-copy">
                  <strong>Why this suits your group:</strong> {parsedSelected.reason}
                </p>
              )}

              {selectedActivity.status !== "cancelled" && (() => {
                const isInviteOnly = (selectedActivity.participation_policy ?? "open") === "invite_only";
                const isInvited = mySelectedRsvp !== undefined;
                if (isInviteOnly && !isInvited) {
                  return (
                    <p className="muted-copy" style={{ marginTop: 4 }}>
                      This activity is invitation-only. Ask the creator or an admin to invite you.
                    </p>
                  );
                }
                return (
                  <div className="form-actions">
                    {mySelectedRsvp !== "accepted" && (
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={rsvpMutation.isPending}
                        onClick={() => rsvpMutation.mutate({ activityId: selectedActivity.id, rsvp: "accepted" })}
                      >
                        <Check size={14} aria-hidden="true" /> Accept
                      </button>
                    )}
                    {mySelectedRsvp !== "maybe" && (
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={rsvpMutation.isPending}
                        onClick={() => rsvpMutation.mutate({ activityId: selectedActivity.id, rsvp: "maybe" })}
                      >
                        Maybe
                      </button>
                    )}
                    {mySelectedRsvp !== "declined" && (
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={rsvpMutation.isPending}
                        onClick={() => rsvpMutation.mutate({ activityId: selectedActivity.id, rsvp: "declined" })}
                      >
                        <X size={14} aria-hidden="true" /> {mySelectedRsvp === "accepted" ? "Leave Activity" : "Decline"}
                      </button>
                    )}
                  </div>
                );
              })()}

              <div className="mf-attendance-strip" aria-label="Attendance summary">
                <span className="mf-att-pill is-going">{joinedParticipants.length} going</span>
                <span className="mf-att-pill is-maybe">{maybeParticipants.length} maybe</span>
                <span className="mf-att-pill is-pending">{pendingParticipants.length} pending</span>
              </div>

              {maybeParticipants.length > 0 && (
                <>
                  <h4>Maybe ({maybeParticipants.length})</h4>
                  <div className="member-cards">
                    {maybeParticipants.map((p) => (
                      <div key={p.user_id} className="member-card-row">
                        <div className="member-card-copy"><strong>{p.full_name}</strong></div>
                        <span className="role-badge role-member">maybe</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <h4>Going ({joinedParticipants.length})</h4>
              {joinedParticipants.length === 0 ? (
                <p className="muted-copy">No members have joined yet.</p>
              ) : (
                <div className="member-cards">
                  {joinedParticipants.map((p) => (
                    <div key={p.user_id} className="member-card-row">
                      {p.avatar_url ? <img className="activity-member-avatar" src={p.avatar_url} alt="" /> :
                        <span className="activity-member-avatar activity-member-initial" aria-hidden="true">{p.full_name.charAt(0).toUpperCase()}</span>}
                      <div className="member-card-copy"><strong>{p.full_name}</strong></div>
                      <span className="role-badge role-admin">joined</span>
                    </div>
                  ))}
                </div>
              )}

              {pendingParticipants.length > 0 && (
                <>
                  <h4>Pending Invitations ({pendingParticipants.length})</h4>
                  <div className="member-cards">
                    {pendingParticipants.map((p) => (
                      <div key={p.user_id} className="member-card-row">
                        <div className="member-card-copy"><strong>{p.full_name}</strong></div>
                        <span className="role-badge role-member">pending</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {declinedParticipants.length > 0 && (
                <>
                  <h4>Declined ({declinedParticipants.length})</h4>
                  <div className="member-cards">
                    {declinedParticipants.map((p) => (
                      <div key={p.user_id} className="member-card-row">
                        <div className="member-card-copy"><strong>{p.full_name}</strong></div>
                        <span className="role-badge role-member">declined</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {selectedActivity.related_tasks && selectedActivity.related_tasks.length > 0 && (
                <>
                  <h4>Related Tasks ({selectedActivity.related_tasks.length})</h4>
                  <div className="member-cards">
                    {selectedActivity.related_tasks.map((rt) => (
                      <div key={rt.id} className="member-card-row">
                        <div className="member-card-copy">
                          <strong>{rt.title}</strong>
                          <span>{rt.due_date ? `Due: ${rt.due_date}` : "No due date"}</span>
                        </div>
                        <span className="role-badge role-member">{rt.status}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <ActivityPollPanel key={selectedActivity.id} activityId={selectedActivity.id} closed={selectedActivity.status === "cancelled" || selectedActivity.status === "completed"} />

              <h4>Interactive Ideas, Votes &amp; Updates ({contributionsQuery.data?.length ?? 0})</h4>
              {selectedActivity.status !== "cancelled" && (
                <form
                  className="activity-contribution-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!contributionText.trim()) return;
                    addContributionMutation.mutate({
                      activityId: selectedActivity.id,
                      type: contributionType,
                      content: contributionText.trim(),
                    });
                  }}
                >
                  <select
                    aria-label="Contribution type"
                    value={contributionType}
                    onChange={(e) => setContributionType(e.target.value as ActivityContributionType)}
                  >
                    <option value="idea">Idea</option>
                    <option value="vote">Vote</option>
                    <option value="note">Note</option>
                    <option value="completion">Completion</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Share an idea, vote, or update..."
                    value={contributionText}
                    onChange={(e) => setContributionText(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="button button-dark"
                    disabled={!contributionText.trim() || addContributionMutation.isPending}
                  >
                    {addContributionMutation.isPending ? "Posting..." : "Post"}
                  </button>
                </form>
              )}
              {addContributionMutation.isError && (
                <div className="status-banner status-error" role="alert">
                  {addContributionMutation.error instanceof Error ? addContributionMutation.error.message : "Could not post your contribution."}
                </div>
              )}
              {addContributionMutation.isSuccess && (
                <div className="status-banner status-success" role="status">Contribution posted.</div>
              )}
              {(() => {
                const votes = (contributionsQuery.data ?? []).filter((c) => c.contribution_type === "vote");
                if (votes.length === 0) return null;
                const tally = new Map<string, number>();
                for (const v of votes) {
                  const key = v.content.trim();
                  tally.set(key, (tally.get(key) ?? 0) + 1);
                }
                const entries = Array.from(tally.entries()).sort((a, b) => b[1] - a[1]);
                return (
                  <div className="vote-tally-box">
                    <strong style={{ fontSize: 12 }}>Live Vote Tally ({votes.length})</strong>
                    {entries.map(([label, count]) => {
                      const pct = Math.round((count / votes.length) * 100);
                      return (
                        <div key={label} className="vote-tally-row">
                          <div className="vote-tally-head">
                            <span>{label}</span>
                            <span>{count} ({pct}%)</span>
                          </div>
                          <div className="vote-tally-bar">
                            <div className="vote-tally-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
              {(contributionsQuery.data ?? []).length === 0 ? (
                <p className="muted-copy" style={{ marginTop: 6 }}>
                  No ideas or votes yet. Be the first to contribute!
                </p>
              ) : (
                <div className="member-cards" style={{ marginTop: 8 }}>
                  {(contributionsQuery.data ?? []).map((c) => (
                    <div key={c.id} className="member-card-row contribution-row">
                      <div className="member-card-copy">
                        <strong>{c.user_name}</strong>
                        <span>{c.content}</span>
                      </div>
                      <span className="role-badge role-member">{c.contribution_type}</span>
                      {c.contribution_type === "idea" && selectedActivity.status !== "cancelled" && (() => {
                        const voted = (contributionsQuery.data ?? []).some(
                          v => v.contribution_type === "vote" && v.user_id === user?.id && v.content.trim() === c.content.trim(),
                        );
                        return (
                          <button type="button" className="button button-outline" aria-pressed={voted}
                            disabled={voted || addContributionMutation.isPending}
                            onClick={() => addContributionMutation.mutate({
                              activityId: selectedActivity.id, type: "vote", content: c.content.trim(),
                            })}>
                            {voted ? "Voted" : "Vote"}
                          </button>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              )}

              {(selectedActivity.created_by === user?.id ||
                selectedFamily.role === "owner" ||
                selectedFamily.role === "admin") &&
                selectedActivity.status !== "cancelled" && (
                  <div className="form-actions" style={{ marginTop: 14 }}>
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => openInviteModal(selectedActivity)}
                    >
                      <UsersRound size={14} aria-hidden="true" /> Invite Members
                    </button>
                    {selectedActivity.status === "proposed" && (
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={confirmMutation.isPending}
                        onClick={() => confirmMutation.mutate(selectedActivity.id)}
                      >
                        Confirm Activity
                      </button>
                    )}
                    {selectedActivity.status !== "completed" && (
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={completeMutation.isPending}
                        onClick={() => completeMutation.mutate(selectedActivity.id)}
                      >
                        Mark Completed
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={cancelMutation.isPending}
                      onClick={() => cancelMutation.mutate(selectedActivity.id)}
                    >
                      Cancel Activity
                    </button>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {inviteModalActivity && (() => {
        const invitedMap = new Map(inviteModalActivity.participants.map((p) => [p.user_id, p]));
        const uninvitedMembers = members.filter((m) => !invitedMap.has(m.user_id));
        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Invite members">
            <div className="panel modal-card" style={{ width: "min(480px, 100%)", maxHeight: "86vh", overflowY: "auto" }}>
              <div className="panel-heading">
                <div><h3>Invite Members · {inviteModalActivity.title}</h3></div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close invite modal"
                  onClick={() => setInviteModalActivity(null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="activity-detail-body" style={{ marginTop: 12 }}>
                {inviteModalActivity.participants.length > 0 && (
                  <div>
                    <h4>Already Invited ({inviteModalActivity.participants.length})</h4>
                    <div className="member-cards">
                      {inviteModalActivity.participants.map((p) => (
                        <div key={p.user_id} className="member-card-row">
                          <div className="member-card-copy"><strong>{p.full_name}</strong></div>
                          <span className={`role-badge role-${p.rsvp_status === "accepted" ? "admin" : "member"}`}>
                            {p.rsvp_status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="field">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>Select members to invite ({uninvitedMembers.length} available)</span>
                    {uninvitedMembers.length > 0 && (
                      <button
                        type="button"
                        className="text-link"
                        style={{ background: "none", border: 0, cursor: "pointer", fontSize: 12 }}
                        onClick={() =>
                          setInviteSelectionIds(
                            inviteSelectionIds.length === uninvitedMembers.length
                              ? []
                              : uninvitedMembers.map((m) => m.user_id),
                          )
                        }
                      >
                        {inviteSelectionIds.length === uninvitedMembers.length
                          ? "Clear selection"
                          : "Select all"}
                      </button>
                    )}
                  </div>
                  {uninvitedMembers.length === 0 ? (
                    <p className="muted-copy">All group members have already been invited.</p>
                  ) : (
                    <div className="participant-checklist">
                      {uninvitedMembers.map((m) => (
                        <label key={m.user_id} className="participant-check-item">
                          <input
                            type="checkbox"
                            checked={inviteSelectionIds.includes(m.user_id)}
                            onChange={() =>
                              setInviteSelectionIds((prev) =>
                                prev.includes(m.user_id)
                                  ? prev.filter((id) => id !== m.user_id)
                                  : [...prev, m.user_id],
                              )
                            }
                          />
                          <span>{m.full_name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {uninvitedMembers.length > 0 && (
                  <button
                    type="button"
                    className="button button-dark"
                    disabled={inviteSelectionIds.length === 0 || inviteMutation.isPending}
                    onClick={() =>
                      inviteMutation.mutate({
                        activityId: inviteModalActivity.id,
                        ids: inviteSelectionIds,
                      })
                    }
                  >
                    {inviteMutation.isPending ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <UsersRound size={14} aria-hidden="true" />
                    )}
                    Send Invitations ({inviteSelectionIds.length})
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function ActivityCard({
  activity,
  currentUserId,
  canManage,
  onOpen,
  onJoin,
  onInvite,
  isRsvpPending,
}: {
  activity: ActivityRecord;
  currentUserId?: string;
  canManage: boolean;
  onOpen: () => void;
  onJoin: () => void;
  onInvite: () => void;
  isRsvpPending: boolean;
}) {
  const acceptedCount = activity.participants.filter((p) => p.rsvp_status === "accepted").length;
  const pendingCount = activity.participants.filter((p) => p.rsvp_status === "pending").length;
  const myStatus = activity.participants.find((p) => p.user_id === currentUserId)?.rsvp_status;
  const isInviteOnly = (activity.participation_policy ?? "open") === "invite_only";
  const canJoin = activity.status !== "cancelled" && myStatus !== "accepted" && (!isInviteOnly || myStatus !== undefined);
  const parsed = parseActivityDescription(activity.description);

  return (
    <div className="activity-card-btn surface-3d" style={{ cursor: "default" }}>
      <button type="button" className="activity-card-hit" onClick={onOpen}>
        <ActivityPreview category={activity.category} />
        <div className="activity-card-top">
          <span className={`role-badge role-${activity.status === "confirmed" ? "admin" : "owner"}`}>
            {activity.status}
          </span>
          <small>{isInviteOnly ? "Invite-only" : activity.category}</small>
        </div>
        <strong>{activity.title}</strong>
        {parsed.summary && (
          <span className="activity-card-summary">
            {parsed.summary.slice(0, 95)}
            {parsed.summary.length > 95 ? "…" : ""}
          </span>
        )}
        <div className="activity-meta-list">
          <span><CalendarDays size={13} aria-hidden="true" /> {activity.activity_date}</span>
          {activity.start_time && <span><Clock3 size={13} aria-hidden="true" /> {activity.start_time}</span>}
          {parsed.duration && <span>{parsed.duration}</span>}
          {parsed.mode && <span>{parsed.mode}</span>}
          {activity.location && <span><MapPin size={13} aria-hidden="true" /> {activity.location}</span>}
        </div>
      </button>
      <div className="activity-card-footer">
        <span className="activity-rsvp-foot">
          {acceptedCount} joined{pendingCount > 0 ? ` · ${pendingCount} pending` : ""}
        </span>
        <div className="form-actions" style={{ gap: 6 }}>
          {canManage && activity.status !== "cancelled" && (
            <button
              type="button"
              className="button button-outline"
              style={{ padding: "4px 8px", minHeight: 28, fontSize: 11 }}
              onClick={onInvite}
            >
              Invite
            </button>
          )}
          {canJoin ? (
            <button
              type="button"
              className="button button-outline"
              style={{ padding: "4px 10px", minHeight: 28, fontSize: 11.5 }}
              disabled={isRsvpPending}
              onClick={onJoin}
            >
              Join
            </button>
          ) : myStatus === "accepted" ? (
            <span className="role-badge role-admin">Joined</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
