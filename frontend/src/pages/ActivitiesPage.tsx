import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Check,
  Clock3,
  Loader2,
  MapPin,
  Plus,
  UsersRound,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  cancelFamilyActivity,
  createFamilyActivity,
  listFamilies,
  listFamilyActivities,
  listFamilyMembers,
  respondToActivityInvitation,
  updateFamilyActivity,
} from "../lib/api";
import type { ActivityCategory, ActivityRecord } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useUiStore } from "../uiStore";

const CATEGORIES: { value: ActivityCategory; label: string }[] = [
  { value: "dinner", label: "Family Dinner" },
  { value: "birthday", label: "Birthday" },
  { value: "outing", label: "Weekend Outing" },
  { value: "trip", label: "Trip / Vacation" },
  { value: "celebration", label: "Celebration" },
  { value: "meeting", label: "Family Meeting" },
  { value: "picnic", label: "Picnic" },
  { value: "general", label: "General" },
];

export function ActivitiesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);
  const setActiveFamilyId = useUiStore((s) => s.setActiveFamilyId);

  const [showCreate, setShowCreate] = useState(false);
  const [selectedActivity, setSelectedActivity] = useState<ActivityRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Create form state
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
    mutationFn: () =>
      createFamilyActivity({
        family_id: familyId!,
        title: title.trim(),
        category,
        activity_date: activityDate,
        start_time: startTime || null,
        end_time: endTime || null,
        location: location.trim() || null,
        description: description.trim(),
        status: "proposed",
        participant_ids: selectedParticipantIds,
        idempotency_key: formKey,
      }),
    onSuccess: async () => {
      setShowCreate(false);
      setTitle("");
      setActivityDate("");
      setStartTime("");
      setEndTime("");
      setLocation("");
      setDescription("");
      setSelectedParticipantIds([]);
      setFormKey(`act-${Date.now()}`);
      setFeedback({ type: "success", text: "Activity created and invitations sent." });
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
    mutationFn: ({ activityId, rsvp }: { activityId: string; rsvp: "accepted" | "declined" }) =>
      respondToActivityInvitation(activityId, rsvp),
    onSuccess: async (updated) => {
      setSelectedActivity((curr) => (curr?.id === updated.id ? updated : curr));
      setFeedback({ type: "success", text: "Your response has been saved." });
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

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    if (!title.trim() || !activityDate) {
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

  if (familiesQuery.isPending) {
    return (
      <div className="status-banner status-info">
        <Loader2 size={16} className="spin" /> Loading families...
      </div>
    );
  }

  if (!selectedFamily) {
    return (
      <div className="future-page">
        <div className="future-icon"><UsersRound size={25} /></div>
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

  const activities = activitiesQuery.data ?? [];
  const todayIso = new Date().toISOString().slice(0, 10);

  const myPendingInvitations = activities.filter(
    (act) =>
      act.status !== "cancelled" &&
      act.participants.some((p) => p.user_id === user?.id && p.rsvp_status === "pending"),
  );

  const upcomingActivities = activities.filter(
    (act) =>
      (act.status === "proposed" || act.status === "confirmed") && act.activity_date >= todayIso,
  );

  const pastOrCancelled = activities.filter(
    (act) =>
      act.status === "completed" || act.status === "cancelled" || act.activity_date < todayIso,
  );

  const members = membersQuery.data ?? [];

  return (
    <div className="activities-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> FAMILY CALENDAR &amp; RSVPS</div>
          <h1>Family Activities</h1>
          <p className="welcome-subtitle">
            Plan gatherings, track RSVPs, and coordinate with {selectedFamily.name}.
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
          <button type="button" className="button button-dark" onClick={() => setShowCreate(true)}>
            <Plus size={16} /> Create Activity
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`status-banner ${feedback.type === "success" ? "status-success" : "status-error"}`}
          role={feedback.type === "error" ? "alert" : "status"}
        >
          {feedback.text}
        </div>
      )}

      {activitiesQuery.isPending ? (
        <div className="status-banner status-info">
          <Loader2 size={15} className="spin" /> Loading activities...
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
                {myPendingInvitations.map((act) => (
                  <div key={act.id} className="member-card-row">
                    <div className="member-card-copy">
                      <strong>{act.title}</strong>
                      <span>
                        {act.activity_date}
                        {act.start_time ? ` · ${act.start_time}` : ""}
                        {act.location ? ` · ${act.location}` : ""}
                      </span>
                    </div>
                    <div className="form-actions">
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={rsvpMutation.isPending}
                        onClick={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "accepted" })}
                      >
                        <Check size={14} /> Accept
                      </button>
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={rsvpMutation.isPending}
                        onClick={() => rsvpMutation.mutate({ activityId: act.id, rsvp: "declined" })}
                      >
                        <X size={14} /> Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel form-panel">
            <div className="panel-heading">
              <div><h3>Upcoming Activities ({upcomingActivities.length})</h3></div>
            </div>
            {upcomingActivities.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 12 }}>
                No upcoming activities yet. Create one manually or ask the Family AI Assistant!
              </p>
            ) : (
              <div className="activities-grid">
                {upcomingActivities.map((act) => (
                  <ActivityCard
                    key={act.id}
                    activity={act}
                    onOpen={() => setSelectedActivity(act)}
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
                    onOpen={() => setSelectedActivity(act)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create activity">
          <div className="panel modal-card" style={{ width: "min(500px, 100%)" }}>
            <div className="panel-heading">
              <div><h3>Create Family Activity</h3></div>
              <button type="button" className="icon-button" onClick={() => setShowCreate(false)}>
                <X size={16} />
              </button>
            </div>
            <form className="auth-form" style={{ marginTop: 12 }} onSubmit={handleCreateSubmit}>
              <label className="field">
                <span>Title</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sunday Family Dinner"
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
                  placeholder="e.g. At home"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </label>

              <label className="field">
                <span>Description (optional)</span>
                <input
                  type="text"
                  placeholder="Notes or agenda"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <div className="field">
                <span>Invite family members</span>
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
                {createMutation.isPending ? <Loader2 size={15} className="spin" /> : <CalendarDays size={15} />}
                {createMutation.isPending ? "Creating..." : "Create Activity"}
              </button>
            </form>
          </div>
        </div>
      )}

      {selectedActivity && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Activity details">
          <div className="panel modal-card" style={{ width: "min(500px, 100%)" }}>
            <div className="panel-heading">
              <div>
                <h3>{selectedActivity.title}</h3>
              </div>
              <button type="button" className="icon-button" onClick={() => setSelectedActivity(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="activity-detail-body">
              <span className={`role-badge role-${selectedActivity.status === "confirmed" ? "admin" : "owner"}`}>
                {selectedActivity.status} · {selectedActivity.category}
              </span>
              {selectedActivity.description && <p>{selectedActivity.description}</p>}
              <div className="activity-meta-list">
                <span><CalendarDays size={14} /> {selectedActivity.activity_date}</span>
                {selectedActivity.start_time && (
                  <span><Clock3 size={14} /> {selectedActivity.start_time}{selectedActivity.end_time ? ` – ${selectedActivity.end_time}` : ""}</span>
                )}
                {selectedActivity.location && <span><MapPin size={14} /> {selectedActivity.location}</span>}
              </div>

              <h4>Participants ({selectedActivity.participants.length})</h4>
              <div className="member-cards">
                {selectedActivity.participants.map((p) => (
                  <div key={p.user_id} className="member-card-row">
                    <div className="member-card-copy">
                      <strong>{p.full_name}</strong>
                    </div>
                    <span className={`role-badge role-${p.rsvp_status === "accepted" ? "admin" : "member"}`}>
                      {p.rsvp_status}
                    </span>
                  </div>
                ))}
              </div>

              {(selectedActivity.created_by === user?.id ||
                selectedFamily.role === "owner" ||
                selectedFamily.role === "admin") &&
                selectedActivity.status !== "cancelled" && (
                  <div className="form-actions" style={{ marginTop: 14 }}>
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
    </div>
  );
}

function ActivityCard({ activity, onOpen }: { activity: ActivityRecord; onOpen: () => void }) {
  const acceptedCount = activity.participants.filter((p) => p.rsvp_status === "accepted").length;
  return (
    <button type="button" className="activity-card-btn" onClick={onOpen}>
      <div className="activity-card-top">
        <span className={`role-badge role-${activity.status === "confirmed" ? "admin" : "owner"}`}>
          {activity.status}
        </span>
        <small>{activity.category}</small>
      </div>
      <strong>{activity.title}</strong>
      <div className="activity-meta-list">
        <span><CalendarDays size={13} /> {activity.activity_date}</span>
        {activity.start_time && <span><Clock3 size={13} /> {activity.start_time}</span>}
        {activity.location && <span><MapPin size={13} /> {activity.location}</span>}
      </div>
      <div className="activity-rsvp-foot">
        {acceptedCount} of {activity.participants.length} accepted
      </div>
    </button>
  );
}
