import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  Check,
  CheckSquare,
  Loader2,
  Plus,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  cancelFamilyTask,
  completeFamilyTask,
  createFamilyTask,
  listFamilies,
  listFamilyActivities,
  listFamilyMembers,
  listFamilyTasks,
  listMyNotifications,
  markNotificationRead,
  updateFamilyTask,
} from "../lib/api";
import type { TaskPriority, TaskRecord, TaskStatus } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useUiStore } from "../uiStore";

type TaskView = "all" | "mine" | "assigned_by_me" | "completed" | "overdue";

export function TasksPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);
  const setActiveFamilyId = useUiStore((s) => s.setActiveFamilyId);

  const [view, setView] = useState<TaskView>("all");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [dueDateFilter, setDueDateFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Create form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [activityId, setActivityId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [formKey, setFormKey] = useState(() => `task-${Date.now()}`);

  const familiesQuery = useQuery({ queryKey: ["families"], queryFn: listFamilies });
  const families = familiesQuery.data ?? [];
  const selectedFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;
  const familyId = selectedFamily?.id ?? null;

  useEffect(() => {
    if (selectedFamily && selectedFamily.id !== activeFamilyId) {
      setActiveFamilyId(selectedFamily.id);
    }
  }, [selectedFamily, activeFamilyId, setActiveFamilyId]);

  const tasksQuery = useQuery({
    queryKey: [
      "family-tasks",
      familyId,
      view,
      statusFilter,
      priorityFilter,
      assigneeFilter,
      dueDateFilter,
      searchQuery,
    ],
    queryFn: () =>
      listFamilyTasks({
        familyId: familyId!,
        view,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        assignedTo: assigneeFilter || undefined,
        dueDate: dueDateFilter || undefined,
        q: searchQuery.trim() || undefined,
      }),
    enabled: Boolean(familyId),
  });

  const membersQuery = useQuery({
    queryKey: ["family-members", familyId],
    queryFn: () => listFamilyMembers(familyId!),
    enabled: Boolean(familyId),
  });

  const activitiesQuery = useQuery({
    queryKey: ["family-activities", familyId],
    queryFn: () => listFamilyActivities(familyId!),
    enabled: Boolean(familyId),
  });

  const notificationsQuery = useQuery({
    queryKey: ["my-notifications"],
    queryFn: listMyNotifications,
  });

  // Supabase Realtime for tasks and user's own notifications
  useEffect(() => {
    if (!supabase || !familyId) return;

    const channel = supabase
      .channel(`tasks-live-${familyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "family_tasks",
          filter: `family_id=eq.${familyId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["family-tasks", familyId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "family_notifications",
          filter: user?.id ? `user_id=eq.${user.id}` : undefined,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [familyId, user?.id, queryClient]);

  const createMutation = useMutation({
    mutationFn: () =>
      createFamilyTask({
        family_id: familyId!,
        title: title.trim(),
        description: description.trim(),
        assigned_to: assignedTo || null,
        activity_id: activityId || null,
        due_date: dueDate || null,
        due_time: dueTime || null,
        priority,
        idempotency_key: formKey,
      }),
    onSuccess: async () => {
      setShowCreate(false);
      setTitle("");
      setDescription("");
      setAssignedTo("");
      setActivityId("");
      setDueDate("");
      setDueTime("");
      setPriority("medium");
      setFormKey(`task-${Date.now()}`);
      setFeedback({ type: "success", text: "Task created." });
      await queryClient.invalidateQueries({ queryKey: ["family-tasks", familyId] });
      await queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not create task.",
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
      updateFamilyTask(taskId, { status }),
    onSuccess: async (updated) => {
      setSelectedTask((curr) => (curr?.id === updated.id ? updated : curr));
      await queryClient.invalidateQueries({ queryKey: ["family-tasks", familyId] });
    },
  });

  const completeMutation = useMutation({
    mutationFn: (taskId: string) => completeFamilyTask(taskId),
    onSuccess: async (updated) => {
      setSelectedTask((curr) => (curr?.id === updated.id ? updated : curr));
      setFeedback({ type: "success", text: `Completed "${updated.title}".` });
      await queryClient.invalidateQueries({ queryKey: ["family-tasks", familyId] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (taskId: string) => cancelFamilyTask(taskId),
    onSuccess: async (updated) => {
      setSelectedTask((curr) => (curr?.id === updated.id ? updated : curr));
      setFeedback({ type: "success", text: `Cancelled "${updated.title}".` });
      await queryClient.invalidateQueries({ queryKey: ["family-tasks", familyId] });
    },
  });

  const readNotifMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
  });

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    if (!title.trim()) {
      setFeedback({ type: "error", text: "Please enter a task title." });
      return;
    }
    createMutation.mutate();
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
        <p>Create or join a family space to coordinate responsibilities and tasks.</p>
        <div className="form-actions">
          <Link to="/families/new" className="button button-dark">Create a family</Link>
          <Link to="/join" className="button button-outline">Join with invite</Link>
        </div>
      </div>
    );
  }

  const counts = tasksQuery.data?.counts ?? { total: 0, pending: 0, in_progress: 0, completed: 0, overdue: 0 };
  const tasks = tasksQuery.data?.items ?? [];
  const members = membersQuery.data ?? [];
  const activities = activitiesQuery.data ?? [];
  const unreadNotifs = (notificationsQuery.data ?? []).filter((n) => !n.is_read);

  return (
    <div className="tasks-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> FAMILY TASK COORDINATION</div>
          <h1>Family Tasks</h1>
          <p className="welcome-subtitle">
            Assign responsibilities, track progress, and coordinate {selectedFamily.name}.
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
              <option key={fam.id} value={fam.id}>{fam.name}</option>
            ))}
          </select>
          <button type="button" className="button button-dark" onClick={() => setShowCreate(true)}>
            <Plus size={16} /> New Task
          </button>
        </div>
      </div>

      {unreadNotifs.length > 0 && (
        <div className="panel form-panel" style={{ padding: "12px 16px" }}>
          <div className="panel-heading">
            <div><Bell size={15} className="accent-icon" /><h3>Notifications ({unreadNotifs.length})</h3></div>
          </div>
          <div className="member-cards" style={{ marginTop: 8 }}>
            {unreadNotifs.slice(0, 3).map((n) => (
              <div key={n.id} className="member-card-row">
                <div className="member-card-copy"><span>{n.message}</span></div>
                <button
                  type="button"
                  className="button button-outline retry-btn"
                  onClick={() => readNotifMutation.mutate(n.id)}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="tasks-stats-grid">
        <div className="stat-chip"><strong>{counts.total}</strong><span>Total tasks</span></div>
        <div className="stat-chip"><strong>{counts.pending}</strong><span>Pending</span></div>
        <div className="stat-chip"><strong>{counts.in_progress}</strong><span>In progress</span></div>
        <div className="stat-chip"><strong>{counts.completed}</strong><span>Completed</span></div>
        <div className="stat-chip"><strong style={{ color: "#b44b39" }}>{counts.overdue}</strong><span>Overdue</span></div>
      </div>

      <div className="panel form-panel">
        <div className="catchup-tabs" role="tablist" aria-label="Task views">
          {(
            [
              { id: "all", label: "All Family Tasks" },
              { id: "mine", label: "My Tasks" },
              { id: "assigned_by_me", label: "Assigned by Me" },
              { id: "completed", label: "Completed" },
              { id: "overdue", label: "Overdue" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={view === tab.id}
              className={`catchup-tab ${view === tab.id ? "catchup-tab-active" : ""}`}
              onClick={() => setView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="tasks-filter-bar">
          <div className="chat-search-box" style={{ margin: 0, flex: 1, minWidth: 180 }}>
            <Search size={14} />
            <input
              type="search"
              placeholder="Search tasks by title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search tasks"
            />
          </div>

          <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select aria-label="Filter by priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
            <option value="">All priorities</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>

          <select aria-label="Filter by member" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="">All members</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.full_name}</option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Filter by due date"
            value={dueDateFilter}
            onChange={(e) => setDueDateFilter(e.target.value)}
          />
        </div>

        {feedback && (
          <div
            className={`status-banner ${feedback.type === "success" ? "status-success" : "status-error"}`}
            role={feedback.type === "error" ? "alert" : "status"}
            style={{ marginTop: 12 }}
          >
            {feedback.text}
          </div>
        )}

        {tasksQuery.isPending ? (
          <div className="status-banner status-info" style={{ marginTop: 12 }}>
            <Loader2 size={15} className="spin" /> Loading tasks...
          </div>
        ) : tasksQuery.isError ? (
          <div className="status-banner status-error" role="alert" style={{ marginTop: 12 }}>
            {tasksQuery.error instanceof Error ? tasksQuery.error.message : "Could not load tasks."}
          </div>
        ) : tasks.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 14 }}>
            No tasks match your current view. Create a task or adjust your filters.
          </p>
        ) : (
          <div className="member-cards" style={{ marginTop: 14 }}>
            {tasks.map((task) => (
              <div key={task.id} className="member-card-row">
                <div className="member-card-copy" style={{ cursor: "pointer" }} onClick={() => setSelectedTask(task)}>
                  <strong>
                    {task.title}{" "}
                    {task.is_overdue && <span className="role-badge role-owner">Overdue</span>}
                  </strong>
                  <span>
                    Assigned to: {task.assigned_to_name ?? "Unassigned"} · By: {task.created_by_name}
                    {task.due_date ? ` · Due: ${task.due_date}` : ""}
                    {task.linked_activity ? ` · Activity: ${task.linked_activity.title}` : ""}
                  </span>
                </div>

                <div className="member-card-actions">
                  <span className={`role-badge role-${task.priority === "urgent" || task.priority === "high" ? "owner" : "member"}`}>
                    {task.priority}
                  </span>
                  <span className={`role-badge role-${task.status === "completed" ? "admin" : "member"}`}>
                    {task.status.replace("_", " ")}
                  </span>
                  {task.status !== "completed" && task.status !== "cancelled" && (
                    <button
                      type="button"
                      className="button button-outline retry-btn"
                      aria-label={`Complete ${task.title}`}
                      disabled={completeMutation.isPending}
                      onClick={() => completeMutation.mutate(task.id)}
                    >
                      <Check size={13} /> Complete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showCreate && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create task">
          <div className="panel modal-card" style={{ width: "min(500px, 100%)" }}>
            <div className="panel-heading">
              <div><h3>New Family Task</h3></div>
              <button type="button" className="icon-button" onClick={() => setShowCreate(false)}>
                <X size={16} />
              </button>
            </div>
            <form className="auth-form" style={{ marginTop: 12 }} onSubmit={handleCreateSubmit}>
              <label className="field">
                <span>Task title</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Buy groceries"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <label className="field">
                <span>Description (optional)</span>
                <input
                  type="text"
                  placeholder="Details or checklist"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <div className="form-row-2">
                <label className="field">
                  <span>Assign to</span>
                  <select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>{m.full_name}</option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>Priority</span>
                  <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
              </div>

              <div className="form-row-2">
                <label className="field">
                  <span>Due date (optional)</span>
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </label>
                <label className="field">
                  <span>Due time (optional)</span>
                  <input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
                </label>
              </div>

              <label className="field">
                <span>Link to activity (optional)</span>
                <select value={activityId} onChange={(e) => setActivityId(e.target.value)}>
                  <option value="">No linked activity</option>
                  {activities.map((a) => (
                    <option key={a.id} value={a.id}>{a.title} ({a.activity_date})</option>
                  ))}
                </select>
              </label>

              <button type="submit" className="button button-dark" disabled={createMutation.isPending}>
                {createMutation.isPending ? <Loader2 size={15} className="spin" /> : <CheckSquare size={15} />}
                {createMutation.isPending ? "Creating..." : "Create Task"}
              </button>
            </form>
          </div>
        </div>
      )}

      {selectedTask && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Task details">
          <div className="panel modal-card" style={{ width: "min(500px, 100%)" }}>
            <div className="panel-heading">
              <div><h3>{selectedTask.title}</h3></div>
              <button type="button" className="icon-button" onClick={() => setSelectedTask(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="activity-detail-body">
              {selectedTask.description && <p>{selectedTask.description}</p>}
              <div className="activity-meta-list">
                <span>Priority: <b>{selectedTask.priority}</b></span>
                <span>Status: <b>{selectedTask.status}</b></span>
                {selectedTask.due_date && (
                  <span><CalendarDays size={13} /> Due {selectedTask.due_date}</span>
                )}
              </div>
              <p className="muted-copy">
                Assigned to: <strong>{selectedTask.assigned_to_name ?? "Unassigned"}</strong> · Created by:{" "}
                <strong>{selectedTask.created_by_name}</strong>
              </p>

              {selectedTask.linked_activity && (
                <div className="invite-preview-box">
                  <small>LINKED ACTIVITY</small>
                  <strong>{selectedTask.linked_activity.title}</strong>
                  <span>
                    Date: {selectedTask.linked_activity.activity_date} · Status:{" "}
                    {selectedTask.linked_activity.status}
                  </span>
                </div>
              )}

              {selectedTask.status !== "cancelled" && (
                <div className="form-actions" style={{ marginTop: 8 }}>
                  {selectedTask.status === "pending" && (
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => statusMutation.mutate({ taskId: selectedTask.id, status: "in_progress" })}
                    >
                      Start Progress
                    </button>
                  )}
                  {selectedTask.status !== "completed" && (
                    <button
                      type="button"
                      className="button button-dark"
                      onClick={() => completeMutation.mutate(selectedTask.id)}
                    >
                      Mark Completed
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => cancelMutation.mutate(selectedTask.id)}
                  >
                    Cancel Task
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
