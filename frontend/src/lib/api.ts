import { supabase } from "./supabase";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

export type FamilyRole = "owner" | "admin" | "member";
export type InviteRole = "admin" | "member";
export type GroupKind = "family" | "friends";

export type Profile = {
  id: string;
  email: string;
  username?: string | null;
  full_name: string;
  avatar_url?: string | null;
  preferred_language?: string;
  created_at?: string | null;
};

export const SUPPORTED_LANGUAGES = [
  { code: "en-IN", label: "English" },
  { code: "te-IN", label: "Telugu (తెలుగు)" },
  { code: "hi-IN", label: "Hindi (हिन्दी)" },
  { code: "ta-IN", label: "Tamil (தமிழ்)" },
  { code: "kn-IN", label: "Kannada (ಕನ್ನಡ)" },
  { code: "ml-IN", label: "Malayalam (മലയാളം)" },
  { code: "bn-IN", label: "Bengali (বাংলা)" },
  { code: "mr-IN", label: "Marathi (मराठी)" },
  { code: "gu-IN", label: "Gujarati (ગુજરાતી)" },
  { code: "pa-IN", label: "Punjabi (ਪੰਜਾਬੀ)" },
  { code: "od-IN", label: "Odia (ଓଡ଼ିଆ)" },
] as const;

export type Family = {
  id: string;
  name: string;
  kind?: GroupKind;
  description?: string;
  image_url?: string | null;
  created_by: string;
  role: FamilyRole;
  member_count: number;
  created_at?: string | null;
};

export type FamilyMember = {
  id: string;
  family_id: string;
  user_id: string;
  role: FamilyRole;
  joined_at?: string | null;
  full_name: string;
  email: string;
  avatar_url?: string | null;
};

export type InvitationSummary = {
  id: string;
  family_id: string;
  email?: string | null;
  role: InviteRole;
  status: string;
  expires_at: string;
  created_at?: string | null;
};

export type InvitationCreated = InvitationSummary & {
  invite_token: string;
  invite_url: string;
};

export type InvitationPreview = {
  family_id: string;
  family_name: string;
  role: InviteRole;
  email?: string | null;
  expires_at: string;
};

export type JoinFamilyResult = {
  family_id: string;
  family_name: string;
  role: FamilyRole;
  already_member: boolean;
};

async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function apiFetch<T>(path: string, init: RequestInit = {}, requireAuth = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  if (requireAuth) {
    const token = await getAccessToken();
    if (!token) {
      throw new Error("You must be signed in to continue.");
    }
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: string };
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export function checkUsernameAvailable(username: string): Promise<{ username: string; available: boolean }> {
  return apiFetch<{ username: string; available: boolean }>(
    `/api/profiles/check-username?username=${encodeURIComponent(username)}`,
    {},
    false,
  );
}

export function getMyProfile(): Promise<Profile> {
  return apiFetch<Profile>("/api/profiles/me");
}

export function updateMyProfile(payload: {
  full_name: string;
  username?: string;
  avatar_url?: string | null;
  preferred_language?: string;
}): Promise<Profile> {
  return apiFetch<Profile>("/api/profiles/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listFamilies(): Promise<Family[]> {
  return apiFetch<Family[]>("/api/families");
}

export function createFamily(payload: {
  name: string;
  kind?: GroupKind;
  description?: string;
  image_url?: string | null;
}): Promise<Family> {
  return apiFetch<Family>("/api/families", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFamilySettings(
  familyId: string,
  payload: { name?: string; description?: string; image_url?: string | null },
): Promise<Family> {
  return apiFetch<Family>(`/api/families/${encodeURIComponent(familyId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listFamilyMembers(familyId: string): Promise<FamilyMember[]> {
  return apiFetch<FamilyMember[]>(`/api/families/${encodeURIComponent(familyId)}/members`);
}

export function updateMemberRole(familyId: string, memberUserId: string, role: InviteRole): Promise<FamilyMember> {
  return apiFetch<FamilyMember>(
    `/api/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(memberUserId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ role }),
    },
  );
}

export function removeFamilyMember(familyId: string, memberUserId: string): Promise<void> {
  return apiFetch<void>(
    `/api/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(memberUserId)}`,
    { method: "DELETE" },
  );
}

export function listInvitations(familyId: string): Promise<InvitationSummary[]> {
  return apiFetch<InvitationSummary[]>(`/api/families/${encodeURIComponent(familyId)}/invitations`);
}

export function createInvitation(
  familyId: string,
  payload: { email?: string; role: InviteRole; expires_in_days?: number },
): Promise<InvitationCreated> {
  return apiFetch<InvitationCreated>(`/api/families/${encodeURIComponent(familyId)}/invitations`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function revokeInvitation(familyId: string, invitationId: string): Promise<void> {
  return apiFetch<void>(
    `/api/families/${encodeURIComponent(familyId)}/invitations/${encodeURIComponent(invitationId)}`,
    { method: "DELETE" },
  );
}

export function verifyInvitation(token: string): Promise<InvitationPreview> {
  return apiFetch<InvitationPreview>(
    `/api/invitations/verify?token=${encodeURIComponent(token)}`,
    {},
    false,
  );
}

export function acceptInvitation(token: string): Promise<JoinFamilyResult> {
  return apiFetch<JoinFamilyResult>("/api/invitations/accept", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}


export type ConversationParticipant = {
  user_id: string;
  username?: string | null;
  full_name: string;
  avatar_url?: string | null;
  last_read_at: string;
  last_read_message_id?: string | null;
};

export type MessageRecord = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  attachment_url?: string | null;
  attachment_type?: "image" | "file" | "voice" | null;
  attachment_name?: string | null;
  created_at: string;
  sender?: {
    id: string;
    username?: string | null;
    full_name: string;
    avatar_url?: string | null;
  };
};

export type ConversationRecord = {
  id: string;
  family_id?: string | null;
  kind: "group" | "direct";
  title: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  participants: ConversationParticipant[];
  last_message?: MessageRecord | null;
  unread_count: number;
};

export type DevAccount = {
  full_name: string;
  username: string;
  email: string;
  password: string;
  user_id: string;
  avatar_url?: string;
};

export function listMyConversations(): Promise<ConversationRecord[]> {
  return apiFetch<ConversationRecord[]>("/api/v1/conversations");
}

export function createConversation(payload: {
  kind: "group" | "direct";
  title?: string;
  family_id?: string | null;
  participant_ids: string[];
}): Promise<ConversationRecord> {
  return apiFetch<ConversationRecord>("/api/v1/conversations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listConversationMessages(conversationId: string, limit = 80): Promise<MessageRecord[]> {
  return apiFetch<MessageRecord[]>(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages?limit=${limit}`,
  );
}

export function sendConversationMessage(
  conversationId: string,
  payload: {
    content: string;
    attachment_url?: string | null;
    attachment_type?: "image" | "file" | "voice" | null;
    attachment_name?: string | null;
  },
): Promise<MessageRecord> {
  return apiFetch<MessageRecord>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function markConversationRead(conversationId: string, lastReadMessageId?: string): Promise<void> {
  return apiFetch<void>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
    body: JSON.stringify({ last_read_message_id: lastReadMessageId ?? null }),
  });
}

export function authorizedCatchUpSummary(
  conversationId: string,
  mode: "quick" | "detailed" | "important",
  daysAway = 3,
) {
  return apiFetch(`/api/v1/conversations/${encodeURIComponent(conversationId)}/catchup/summary`, {
    method: "POST",
    body: JSON.stringify({ mode, days_away: daysAway }),
  });
}

export function authorizedCatchUpAsk(conversationId: string, question: string) {
  return apiFetch(`/api/v1/conversations/${encodeURIComponent(conversationId)}/catchup/ask`, {
    method: "POST",
    body: JSON.stringify({ question }),
  });
}

export function listDevAccounts(): Promise<DevAccount[]> {
  return apiFetch<DevAccount[]>("/api/dev/accounts", {}, false);
}


export type TranscribeVoiceResult = {
  transcribed_text: string;
  detected_language?: string | null;
  status: string;
};

export async function transcribeVoice(
  audioBlob: Blob,
  durationSec?: number,
): Promise<TranscribeVoiceResult> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("You must be signed in to transcribe voice.");
  }

  const cleanMime = (audioBlob.type || "audio/webm").split(";")[0].trim().toLowerCase();
  const ext =
    cleanMime === "audio/mp4" || cleanMime === "audio/m4a"
      ? "m4a"
      : cleanMime === "audio/ogg"
        ? "ogg"
        : cleanMime === "audio/wav"
          ? "wav"
          : "webm";

  const formData = new FormData();
  formData.append("file", audioBlob, `recording.${ext}`);
  if (typeof durationSec === "number" && durationSec > 0) {
    formData.append("duration_sec", String(Math.round(durationSec)));
  }

  const response = await fetch(`${API_BASE_URL}/api/voice/transcribe`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  if (!response.ok) {
    let detail = `Transcription failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: string };
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(detail);
  }

  return response.json() as Promise<TranscribeVoiceResult>;
}


export async function synthesizeMessageAudio(
  messageId: string,
  text: string,
  languageCode?: string,
): Promise<{ blob: Blob; detectedLanguage: string | null }> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("You must be signed in to listen to messages.");
  }

  const response = await fetch(`${API_BASE_URL}/api/voice/synthesize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message_id: messageId,
      text,
      language_code: languageCode ?? "auto",
    }),
  });

  if (!response.ok) {
    let detail = `Audio generation failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: string };
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(detail);
  }

  const blob = await response.blob();
  const detectedLanguage = response.headers.get("X-Detected-Language");
  return { blob, detectedLanguage };
}


export type TranslateMessageResult = {
  message_id: string;
  original_text: string;
  original_language: string;
  translated_text: string;
  target_language: string;
  status: string;
};

export function translateMessage(
  messageId: string,
  targetLanguage: string,
): Promise<TranslateMessageResult> {
  return apiFetch<TranslateMessageResult>("/api/voice/translate", {
    method: "POST",
    body: JSON.stringify({
      message_id: messageId,
      target_language: targetLanguage,
    }),
  });
}


export type AssistantSourceReference = {
  message_id: string;
  conversation_id: string;
  conversation_title: string;
  sender_name: string;
  timestamp: string;
  snippet: string;
};

export type AssistantFinding = {
  kind: "decision" | "suggestion" | "commitment" | "unresolved" | "deadline" | "recommendation";
  text: string;
  source_message_ids: string[];
};

export type AssistantHistoryTurn = {
  question: string;
  reply: string;
};

export type AssistantChatResult = {
  family_id: string;
  family_name: string;
  question: string;
  reply: string;
  found_in_family_data: boolean;
  source_message_ids: string[];
  sources: AssistantSourceReference[];
  findings?: AssistantFinding[];
  activity_proposal?: ActivityProposal | null;
  task_proposal?: TaskProposal | null;
  recommended_tasks?: TaskProposal[];
  suggested_followups?: string[];
  confidence_note?: string | null;
  model_used: string;
};

export function askFamilyAssistant(
  familyId: string,
  question: string,
  options?: { history?: AssistantHistoryTurn[]; timezone?: string },
): Promise<AssistantChatResult> {
  return apiFetch<AssistantChatResult>("/api/v1/assistant/chat", {
    method: "POST",
    body: JSON.stringify({
      family_id: familyId,
      question,
      history: options?.history ?? [],
      timezone: options?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  });
}


export type ActivityCategory =
  | "birthday"
  | "dinner"
  | "outing"
  | "trip"
  | "celebration"
  | "meeting"
  | "picnic"
  | "general";

export type ActivityStatus = "proposed" | "confirmed" | "cancelled" | "completed";
export type RsvpStatus = "pending" | "accepted" | "declined";

export type ActivityParticipant = {
  user_id: string;
  full_name: string;
  username?: string | null;
  avatar_url?: string | null;
  rsvp_status: RsvpStatus;
  responded_at?: string | null;
};

export type ParticipationPolicy = "open" | "invite_only";

export type ActivityRecord = {
  id: string;
  family_id: string;
  title: string;
  description: string;
  category: ActivityCategory;
  activity_date: string;
  start_time?: string | null;
  end_time?: string | null;
  location?: string | null;
  status: ActivityStatus;
  participation_policy?: ParticipationPolicy;
  created_by: string;
  created_at?: string | null;
  updated_at?: string | null;
  participants: ActivityParticipant[];
  related_tasks?: { id: string; title: string; status: string; priority: string; due_date?: string | null }[];
};

export type ActivityProposal = {
  title: string;
  description: string;
  category: ActivityCategory;
  activity_type?: string;
  target_group_type?: string;
  duration_minutes?: number | null;
  materials?: string[];
  participant_count?: number | null;
  difficulty?: string;
  instructions?: string[];
  rules?: string[];
  participation_mode?: string;
  reason?: string | null;
  source_message_ids?: string[];
  activity_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  location?: string | null;
  suggested_participant_ids: string[];
  missing_fields: string[];
  ready_to_confirm: boolean;
};

export function listFamilyActivities(familyId: string): Promise<ActivityRecord[]> {
  return apiFetch<ActivityRecord[]>(
    `/api/v1/activities?family_id=${encodeURIComponent(familyId)}`,
  );
}

export function createFamilyActivity(payload: {
  family_id: string;
  title: string;
  description?: string;
  category?: ActivityCategory;
  activity_date: string;
  start_time?: string | null;
  end_time?: string | null;
  location?: string | null;
  status?: "proposed" | "confirmed";
  participation_policy?: ParticipationPolicy;
  participant_ids?: string[];
  idempotency_key?: string;
}): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>("/api/v1/activities", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFamilyActivity(
  activityId: string,
  payload: {
    title?: string;
    description?: string;
    category?: ActivityCategory;
    activity_date?: string;
    start_time?: string | null;
    end_time?: string | null;
    location?: string | null;
    status?: ActivityStatus;
    participation_policy?: ParticipationPolicy;
  },
): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>(`/api/v1/activities/${encodeURIComponent(activityId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function cancelFamilyActivity(activityId: string): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>(`/api/v1/activities/${encodeURIComponent(activityId)}/cancel`, {
    method: "POST",
  });
}

export function inviteActivityParticipants(
  activityId: string,
  participantIds: string[],
): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>(`/api/v1/activities/${encodeURIComponent(activityId)}/participants`, {
    method: "POST",
    body: JSON.stringify({ participant_ids: participantIds }),
  });
}

export function respondToActivityInvitation(
  activityId: string,
  rsvpStatus: "accepted" | "declined",
): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>(
    `/api/v1/activities/${encodeURIComponent(activityId)}/participants/me`,
    {
      method: "PATCH",
      body: JSON.stringify({ rsvp_status: rsvpStatus }),
    },
  );
}


export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "pending" | "in_progress" | "completed" | "cancelled";

export type TaskRecord = {
  id: string;
  family_id: string;
  title: string;
  description: string;
  created_by: string;
  created_by_name: string;
  assigned_to?: string | null;
  assigned_to_name?: string | null;
  activity_id?: string | null;
  linked_activity?: { id: string; title: string; activity_date: string; status: string } | null;
  due_date?: string | null;
  due_time?: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  is_overdue: boolean;
  completed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type TaskDashboardCounts = {
  total: number;
  pending: number;
  in_progress: number;
  completed: number;
  overdue: number;
};

export type TaskListResult = {
  counts: TaskDashboardCounts;
  items: TaskRecord[];
};

export type TaskProposal = {
  action: "create" | "update";
  task_id?: string | null;
  title: string;
  description: string;
  assigned_to_id?: string | null;
  assigned_to_name?: string | null;
  due_date?: string | null;
  priority: TaskPriority;
  status?: TaskStatus | null;
  activity_id?: string | null;
  reason?: string | null;
  workflow_steps?: string[];
  source_message_ids?: string[];
  missing_fields: string[];
  ready_to_confirm: boolean;
};

export type NotificationRecord = {
  id: string;
  family_id: string;
  user_id: string;
  task_id?: string | null;
  kind: string;
  message: string;
  is_read: boolean;
  created_at?: string | null;
};

export function listFamilyTasks(params: {
  familyId: string;
  view?: "all" | "mine" | "assigned_by_me" | "completed" | "overdue";
  status?: string;
  priority?: string;
  assignedTo?: string;
  dueDate?: string;
  q?: string;
}): Promise<TaskListResult> {
  const sp = new URLSearchParams({ family_id: params.familyId });
  if (params.view) sp.set("view", params.view);
  if (params.status) sp.set("status", params.status);
  if (params.priority) sp.set("priority", params.priority);
  if (params.assignedTo) sp.set("assigned_to", params.assignedTo);
  if (params.dueDate) sp.set("due_date", params.dueDate);
  if (params.q) sp.set("q", params.q);
  return apiFetch<TaskListResult>(`/api/v1/tasks?${sp.toString()}`);
}

export function createFamilyTask(payload: {
  family_id: string;
  title: string;
  description?: string;
  assigned_to?: string | null;
  activity_id?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  priority?: TaskPriority;
  idempotency_key?: string;
}): Promise<TaskRecord> {
  return apiFetch<TaskRecord>("/api/v1/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateFamilyTask(
  taskId: string,
  payload: {
    title?: string;
    description?: string;
    assigned_to?: string | null;
    activity_id?: string | null;
    due_date?: string | null;
    due_time?: string | null;
    priority?: TaskPriority;
    status?: TaskStatus;
  },
): Promise<TaskRecord> {
  return apiFetch<TaskRecord>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function completeFamilyTask(taskId: string): Promise<TaskRecord> {
  return apiFetch<TaskRecord>(`/api/v1/tasks/${encodeURIComponent(taskId)}/complete`, {
    method: "POST",
  });
}

export function cancelFamilyTask(taskId: string): Promise<TaskRecord> {
  return apiFetch<TaskRecord>(`/api/v1/tasks/${encodeURIComponent(taskId)}/cancel`, {
    method: "POST",
  });
}

export function listMyNotifications(): Promise<NotificationRecord[]> {
  return apiFetch<NotificationRecord[]>("/api/v1/tasks/notifications/me");
}

export function markNotificationRead(notificationId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/tasks/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: "POST",
  });
}

export type GameDifficulty = "easy" | "medium" | "challenging";
export type GameStatus = "lobby" | "active" | "completed" | "cancelled";
export type RoundPhase = "lobby" | "question" | "reveal" | "completed" | "cancelled";
export type PlayerJoinStatus = "pending" | "joined" | "declined";

export type GeneratedGameQuestion = {
  round_number: number;
  prompt: string;
  options: string[];
  correct_option_index: number;
  explanation: string;
  points: number;
};

export type GeneratedGamePreview = {
  family_id: string;
  family_name: string;
  title: string;
  description: string;
  game_type: string;
  category: string;
  difficulty: GameDifficulty;
  instructions: string[];
  rules: string[];
  total_rounds: number;
  questions: GeneratedGameQuestion[];
  model_used: string;
};

export type GamePlayer = {
  user_id: string;
  full_name: string;
  avatar_url?: string | null;
  status: PlayerJoinStatus;
  is_ready: boolean;
  joined_at?: string | null;
};

export type GameQuestionPublic = {
  id: string;
  round_number: number;
  prompt: string;
  options: string[];
  points: number;
  correct_option_index?: number | null;
  explanation?: string | null;
};

export type GameAnswerReveal = {
  user_id: string;
  full_name: string;
  selected_option_index: number;
  is_correct: boolean;
  points_awarded: number;
};

export type GameScore = {
  user_id: string;
  full_name: string;
  score: number;
  correct_count: number;
  answered_count: number;
  rank: number;
};

export type GameSessionSummary = {
  id: string;
  family_id: string;
  title: string;
  description: string;
  category: string;
  difficulty: GameDifficulty;
  total_rounds: number;
  min_players: number;
  current_round: number;
  round_phase: RoundPhase;
  status: GameStatus;
  created_by: string;
  created_at?: string | null;
  joined_count: number;
  player_count: number;
  my_status?: PlayerJoinStatus | null;
};

export type GameSessionDetail = {
  id: string;
  family_id: string;
  family_name: string;
  activity_id?: string | null;
  title: string;
  description: string;
  game_type: string;
  category: string;
  difficulty: GameDifficulty;
  instructions: string[];
  rules: string[];
  total_rounds: number;
  min_players: number;
  current_round: number;
  round_phase: RoundPhase;
  status: GameStatus;
  created_by: string;
  created_at?: string | null;
  players: GamePlayer[];
  current_question?: GameQuestionPublic | null;
  my_answer_option_index?: number | null;
  answered_user_ids: string[];
  round_answers: GameAnswerReveal[];
  leaderboard: GameScore[];
  winners: GameScore[];
};

export function generateGamePreview(payload: {
  family_id: string;
  category?: string;
  difficulty?: GameDifficulty;
  rounds?: number;
  topic_hint?: string | null;
}): Promise<GeneratedGamePreview> {
  return apiFetch<GeneratedGamePreview>("/api/v1/games/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listGameSessions(familyId: string): Promise<GameSessionSummary[]> {
  return apiFetch<GameSessionSummary[]>(`/api/v1/games?family_id=${encodeURIComponent(familyId)}`);
}

export function createGameSession(payload: {
  family_id: string;
  title: string;
  description: string;
  category: string;
  difficulty: GameDifficulty;
  instructions: string[];
  rules: string[];
  questions: GeneratedGameQuestion[];
  invited_user_ids: string[];
  min_players?: number;
  activity_id?: string | null;
  idempotency_key?: string;
}): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>("/api/v1/games", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getGameSession(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}`);
}

export function respondToGame(
  sessionId: string,
  action: "join" | "decline",
  isReady = true,
): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/respond`, {
    method: "POST",
    body: JSON.stringify({ action, is_ready: isReady }),
  });
}

export function setGamePlayerReady(sessionId: string, isReady: boolean): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/ready`, {
    method: "POST",
    body: JSON.stringify({ is_ready: isReady }),
  });
}

export function startGameSession(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/start`, {
    method: "POST",
  });
}

export function submitGameAnswer(
  sessionId: string,
  questionId: string,
  selectedOptionIndex: number,
): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/answer`, {
    method: "POST",
    body: JSON.stringify({ question_id: questionId, selected_option_index: selectedOptionIndex }),
  });
}

export function revealGameAnswer(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/reveal`, {
    method: "POST",
  });
}

export function advanceGameRound(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/next`, {
    method: "POST",
  });
}

export function cancelGameSession(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/cancel`, {
    method: "POST",
  });
}
