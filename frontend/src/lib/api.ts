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
  is_demo_account?: boolean;
  created_at?: string | null;
};

export function checkDemoAccess(): Promise<{ demo_access: boolean; user_id: string }> {
  return apiFetch<{ demo_access: boolean; user_id: string }>("/api/demo/access");
}

export const SUPPORTED_LANGUAGES = [
  { code: "en-IN", label: "English", nativeLabel: "English", englishName: "English" },
  { code: "te-IN", label: "Telugu (తెలుగు)", nativeLabel: "తెలుగు", englishName: "Telugu" },
  { code: "hi-IN", label: "Hindi (हिन्दी)", nativeLabel: "हिन्दी", englishName: "Hindi" },
  { code: "ta-IN", label: "Tamil (தமிழ்)", nativeLabel: "தமிழ்", englishName: "Tamil" },
  { code: "kn-IN", label: "Kannada (ಕನ್ನಡ)", nativeLabel: "ಕನ್ನಡ", englishName: "Kannada" },
  { code: "ml-IN", label: "Malayalam (മലയാളം)", nativeLabel: "മലയാളം", englishName: "Malayalam" },
  { code: "bn-IN", label: "Bengali (বাংলা)", nativeLabel: "বাংলা", englishName: "Bengali" },
  { code: "mr-IN", label: "Marathi (मराठी)", nativeLabel: "मराठी", englishName: "Marathi" },
  { code: "gu-IN", label: "Gujarati (ગુજરાતી)", nativeLabel: "ગુજરાતી", englishName: "Gujarati" },
  { code: "pa-IN", label: "Punjabi (ਪੰਜਾਬੀ)", nativeLabel: "ਪੰਜਾਬੀ", englishName: "Punjabi" },
  { code: "od-IN", label: "Odia (ଓଡ଼ିଆ)", nativeLabel: "ଓଡ଼ିଆ", englishName: "Odia" },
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

export function registerUsername(
  username: string,
  fullName: string,
  password: string,
  preferredLanguage = "en-IN",
): Promise<{ username: string; preferred_language?: string }> {
  return apiFetch("/api/auth/register-username", {
    method: "POST",
    body: JSON.stringify({
      username,
      full_name: fullName,
      password,
      preferred_language: preferredLanguage,
    }),
  }, false);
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

export type MessageReplyPreview = {
  id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  attachment_type?: "image" | "file" | "voice" | null;
};

export type MessageRecord = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  attachment_url?: string | null;
  attachment_type?: "image" | "file" | "voice" | null;
  attachment_name?: string | null;
  reply_to_message_id?: string | null;
  reply_to?: MessageReplyPreview | null;
  reactions?: Record<string, string[]>;
  created_at: string;
  sender?: {
    id: string;
    username?: string | null;
    full_name: string;
    avatar_url?: string | null;
  };
};

export type ContactRecord = {
  id: string;
  username?: string | null;
  full_name: string;
  avatar_url?: string | null;
  groups: { id: string; name: string; kind: "family" | "friends" }[];
  last_chatted_at?: string | null;
};

export function listMyContacts(q = ""): Promise<ContactRecord[]> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return apiFetch<ContactRecord[]>(`/api/profiles/contacts${qs}`);
}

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

export function listConversationMessages(
  conversationId: string,
  limit = 60,
  before?: string | null,
): Promise<MessageRecord[]> {
  const beforeParam = before ? `&before=${encodeURIComponent(before)}` : "";
  return apiFetch<MessageRecord[]>(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages?limit=${limit}${beforeParam}`,
  );
}

export function sendConversationMessage(
  conversationId: string,
  payload: {
    content: string;
    attachment_url?: string | null;
    attachment_type?: "image" | "file" | "voice" | null;
    attachment_name?: string | null;
    reply_to_message_id?: string | null;
  },
): Promise<MessageRecord> {
  return apiFetch<MessageRecord>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
): Promise<{ message_id: string; reactions: Record<string, string[]> }> {
  return apiFetch<{ message_id: string; reactions: Record<string, string[]> }>(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    {
      method: "POST",
      body: JSON.stringify({ emoji }),
    },
  );
}

export function markConversationRead(conversationId: string, lastReadMessageId?: string): Promise<void> {
  return apiFetch<void>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
    body: JSON.stringify({ last_read_message_id: lastReadMessageId ?? null }),
  });
}

export type CatchUpPeriod = "today" | "yesterday" | "last_7_days" | "since_last_visit" | "all_recent";

export function authorizedCatchUpSummary(
  conversationId: string,
  mode: "quick" | "detailed" | "important",
  daysAway = 3,
  period: CatchUpPeriod = "since_last_visit",
  timezone?: string,
  outputLanguage = "en-IN",
) {
  return apiFetch(`/api/v1/conversations/${encodeURIComponent(conversationId)}/catchup/summary`, {
    method: "POST",
    body: JSON.stringify({
      mode,
      days_away: daysAway,
      period,
      timezone: timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      output_language: outputLanguage,
    }),
  });
}

// ---------------------------------------------------------------------------
// Festivals, Family Occasions & Real Interactive Polls
// ---------------------------------------------------------------------------

export type SuggestedPoll = {
  question: string;
  options: string[];
};

export type UpcomingOccasion = {
  occasion_key: string;
  occasion_id?: string;
  slug: string;
  title: string;
  emoji: string;
  category: string;
  region: string;
  date: string;
  days_until: number;
  is_user_defined: boolean;
  person_name?: string | null;
  accent: string;
  greeting: string;
  wish_text: string;
  suggested_poll: SuggestedPoll;
  activity_ideas: string[];
  reminder_offset_days: number;
  reminder_status: "ready" | "snoozed" | "dismissed" | "acted";
  should_remind: boolean;
  suppressed_reason?: string | null;
};

export type UpcomingOccasionsResponse = {
  family_id: string;
  today: string;
  timezone: string;
  language: string;
  quiet_hours_active: boolean;
  opted_out: boolean;
  occasions: UpcomingOccasion[];
};

export type FamilyOccasionRecord = {
  id: string;
  family_id: string;
  title: string;
  occasion_type: "birthday" | "anniversary" | "custom";
  person_name?: string | null;
  month: number;
  day: number;
  year?: number | null;
  reminder_days: number[];
};

export function getUpcomingOccasions(
  familyId: string,
  options?: { daysAhead?: number; region?: string; language?: string; timezone?: string },
): Promise<UpcomingOccasionsResponse> {
  const params = new URLSearchParams({ family_id: familyId });
  if (options?.daysAhead) params.set("days_ahead", String(options.daysAhead));
  if (options?.region) params.set("region", options.region);
  if (options?.language) params.set("language", options.language);
  params.set("timezone", options?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  return apiFetch<UpcomingOccasionsResponse>(`/api/v1/occasions/upcoming?${params.toString()}`);
}

export function createFamilyOccasion(payload: {
  family_id: string;
  title: string;
  occasion_type: "birthday" | "anniversary" | "custom";
  person_name?: string | null;
  month: number;
  day: number;
  year?: number | null;
  reminder_days?: number[];
}): Promise<FamilyOccasionRecord> {
  return apiFetch<FamilyOccasionRecord>("/api/v1/occasions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteFamilyOccasion(occasionId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/occasions/${encodeURIComponent(occasionId)}`, {
    method: "DELETE",
  });
}

export function recordOccasionReminderAction(payload: {
  family_id: string;
  occasion_key: string;
  reminder_offset_days: number;
  action: "shown" | "remind_later" | "dismissed" | "acted";
  snooze_hours?: number;
}): Promise<{ status: string; occasion_key: string; snoozed_until?: string | null }> {
  return apiFetch("/api/v1/occasions/reminders/action", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type PollOptionRecord = {
  id: string;
  label: string;
  vote_count: number;
  percentage: number;
  voters: string[];
};

export type FamilyPollRecord = {
  id: string;
  family_id: string;
  conversation_id?: string | null;
  question: string;
  occasion_key?: string | null;
  status: "active" | "closed";
  created_by: string;
  creator_name: string;
  created_at?: string | null;
  total_participants: number;
  my_option_id?: string | null;
  options: PollOptionRecord[];
};

export function listFamilyPolls(familyId: string): Promise<FamilyPollRecord[]> {
  return apiFetch<FamilyPollRecord[]>(`/api/v1/polls?family_id=${encodeURIComponent(familyId)}`);
}

export function createFamilyPoll(payload: {
  family_id: string;
  conversation_id?: string | null;
  question: string;
  options: string[];
  occasion_key?: string | null;
  confirmed: boolean;
}): Promise<FamilyPollRecord> {
  return apiFetch<FamilyPollRecord>("/api/v1/polls", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function voteFamilyPoll(pollId: string, optionId: string): Promise<FamilyPollRecord> {
  return apiFetch<FamilyPollRecord>(`/api/v1/polls/${encodeURIComponent(pollId)}/vote`, {
    method: "POST",
    body: JSON.stringify({ option_id: optionId }),
  });
}

export function closeFamilyPoll(pollId: string): Promise<FamilyPollRecord> {
  return apiFetch<FamilyPollRecord>(`/api/v1/polls/${encodeURIComponent(pollId)}/close`, {
    method: "POST",
  });
}

export function authorizedCatchUpAsk(
  conversationId: string,
  question: string,
  outputLanguage = "en-IN",
) {
  return apiFetch(`/api/v1/conversations/${encodeURIComponent(conversationId)}/catchup/ask`, {
    method: "POST",
    body: JSON.stringify({ question, output_language: outputLanguage }),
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
  languageCode?: string,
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
  if (languageCode && languageCode.trim()) {
    formData.append("language_code", languageCode.trim());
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


function decodeUrlSafeBase64Utf8(b64: string | null): string | null {
  if (!b64) return null;
  try {
    const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return null;
  }
}

export async function synthesizeMessageAudio(
  messageId: string,
  text: string,
  languageCode?: string,
  targetLanguage?: string,
): Promise<{
  blob: Blob;
  detectedLanguage: string | null;
  audioMode: string | null;
  translatedText: string | null;
}> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("You must be signed in to listen to messages.");
  }

  const payload: Record<string, string | undefined> = {
    message_id: messageId,
    text,
    language_code: languageCode ?? "auto",
  };
  if (targetLanguage && targetLanguage.trim()) {
    payload.target_language = targetLanguage.trim();
  }

  const response = await fetch(`${API_BASE_URL}/api/voice/synthesize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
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
  const detectedLanguage = response.headers.get("X-Synthesized-Language") ?? response.headers.get("X-Detected-Language");
  const audioMode = response.headers.get("X-Audio-Mode");
  const translatedText = decodeUrlSafeBase64Utf8(response.headers.get("X-Translated-Text-B64"));
  return { blob, detectedLanguage, audioMode, translatedText };
}


export type TranslateMessageResult = {
  message_id: string;
  original_text: string;
  original_language: string;
  translated_text: string;
  target_language: string;
  skipped_same_language?: boolean;
  status: string;
};

export type LanguageCapability = {
  code: string;
  label: string;
  native_label: string;
  detection_supported?: boolean;
  translation_supported: boolean;
  translation_model?: string;
  stt_supported: boolean;
  tts_supported: boolean;
  ai_companion_supported?: boolean;
  catchup_supported?: boolean;
  note?: string | null;
};

export function getLanguageCapabilities(): Promise<{ languages: LanguageCapability[] }> {
  return apiFetch<{ languages: LanguageCapability[] }>("/api/voice/languages", {}, false);
}

export async function synthesizeArbitraryTextAudio(
  text: string,
  languageCode?: string,
  contextKey = "summary",
): Promise<{ blob: Blob; detectedLanguage: string | null }> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("You must be signed in to play audio.");
  }

  const response = await fetch(`${API_BASE_URL}/api/voice/synthesize-text`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      text,
      language_code: languageCode ?? "auto",
      context_key: contextKey,
    }),
  });

  if (!response.ok) {
    let detail = `Audio generation failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: string };
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  const blob = await response.blob();
  const detectedLanguage = response.headers.get("X-Detected-Language");
  return { blob, detectedLanguage };
}

export function reportTranslationFeedback(
  messageId: string,
  targetLanguage: string,
  reason = "inaccurate",
): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/api/voice/translate-feedback", {
    method: "POST",
    body: JSON.stringify({
      message_id: messageId,
      target_language: targetLanguage,
      reason,
    }),
  });
}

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

export type AudienceOption = {
  id: string;
  name: string;
  kind: "family" | "friends";
  member_count: number;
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
  proposal_id?: string | null;
  game_proposal?: GeneratedGamePreview | null;
  activity_proposal?: ActivityProposal | null;
  story_proposal?: StoryProposal | null;
  task_proposal?: TaskProposal | null;
  recommended_tasks?: TaskProposal[];
  suggested_followups?: string[];
  confidence_note?: string | null;
  intent?: string | null;
  intent_confidence?: number | null;
  clarification_required?: boolean;
  clarification_question?: string | null;
  audience_selection_required?: boolean;
  audience_options?: AudienceOption[];
  experience_type?: string | null;
  available_actions?: string[];
  execution_status?: string | null;
  navigation_target?: string | null;
  proactive_suggestion?: ProactiveSuggestionItem | null;
  model_used: string;
};

export function askFamilyAssistant(
  familyId: string | null | undefined,
  question: string,
  options?: {
    history?: AssistantHistoryTurn[];
    timezone?: string;
    proposalId?: string | null;
    outputLanguage?: string | null;
  },
): Promise<AssistantChatResult> {
  return apiFetch<AssistantChatResult>("/api/v1/assistant/chat", {
    method: "POST",
    body: JSON.stringify({
      family_id: familyId ?? null,
      question,
      history: options?.history ?? [],
      timezone: options?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      proposal_id: options?.proposalId ?? null,
      output_language: options?.outputLanguage ?? null,
    }),
  });
}

export function draftFamilyMessage(familyId: string, instruction: string): Promise<{
  recipient_id: string | null;
  content: string;
  clarification: string | null;
}> {
  return apiFetch("/api/v1/assistant/family-message/draft", {
    method: "POST",
    body: JSON.stringify({ family_id: familyId, instruction }),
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
export type RsvpStatus = "pending" | "accepted" | "maybe" | "declined";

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
  rsvpStatus: "accepted" | "maybe" | "declined",
): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>(
    `/api/v1/activities/${encodeURIComponent(activityId)}/participants/me`,
    {
      method: "PATCH",
      body: JSON.stringify({ rsvp_status: rsvpStatus }),
    },
  );
}

export type ActivityContributionType = "idea" | "vote" | "completion" | "note";

export type ActivityContribution = {
  id: string;
  activity_id: string;
  user_id: string;
  user_name: string;
  contribution_type: ActivityContributionType;
  content: string;
  option_key?: string | null;
  created_at: string;
};

export function listActivityContributions(activityId: string): Promise<ActivityContribution[]> {
  return apiFetch<ActivityContribution[]>(
    `/api/v1/activities/${encodeURIComponent(activityId)}/contributions`,
  );
}

export function addActivityContribution(
  activityId: string,
  payload: {
    contribution_type: ActivityContributionType;
    content: string;
    option_key?: string | null;
  },
): Promise<ActivityContribution> {
  return apiFetch<ActivityContribution>(
    `/api/v1/activities/${encodeURIComponent(activityId)}/contributions`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function completeFamilyActivity(activityId: string): Promise<ActivityRecord> {
  return apiFetch<ActivityRecord>(
    `/api/v1/activities/${encodeURIComponent(activityId)}/complete`,
    {
      method: "POST",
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
export type HostPersonality = "energetic" | "funny" | "calm" | "competitive" | "mystery" | "storytelling";
export type GameResponseType =
  | "multiple_choice"
  | "voting"
  | "player_nomination"
  | "creative_response"
  | "text_response"
  | "prediction"
  | "guessing"
  | "sequential_contribution"
  | "timed_response";

export type GeneratedGameQuestion = {
  round_number: number;
  prompt: string;
  response_type?: GameResponseType;
  options: string[];
  correct_option_index?: number | null;
  explanation: string;
  points: number;
  time_limit_seconds?: number;
};

export type GeneratedGamePreview = {
  family_id: string;
  family_name: string;
  title: string;
  description: string;
  game_type: string;
  category: string;
  difficulty: GameDifficulty;
  estimated_duration_minutes?: number;
  max_participants?: number;
  participation_modes?: string[];
  objective?: string;
  winning_conditions?: string;
  scoring_model?: string;
  materials?: string[];
  host_personality?: HostPersonality;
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
  response_type?: GameResponseType;
  options: string[];
  points: number;
  time_limit_seconds?: number;
  correct_option_index?: number | null;
  explanation?: string | null;
};

export type GameAnswerReveal = {
  user_id: string;
  full_name: string;
  selected_option_index?: number | null;
  response_text?: string | null;
  target_user_id?: string | null;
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
  game_type?: string;
  category: string;
  difficulty: GameDifficulty;
  estimated_duration_minutes?: number;
  total_rounds: number;
  min_players: number;
  current_round: number;
  round_phase: RoundPhase;
  status: GameStatus;
  is_paused?: boolean;
  session_code?: string | null;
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
  estimated_duration_minutes?: number;
  max_participants?: number;
  participation_modes?: string[];
  objective?: string;
  winning_conditions?: string;
  scoring_model?: string;
  materials?: string[];
  host_personality?: HostPersonality;
  host_announcement?: string | null;
  session_code?: string | null;
  is_paused?: boolean;
  remaining_seconds?: number | null;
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
  my_response_text?: string | null;
  my_target_user_id?: string | null;
  answered_user_ids: string[];
  round_answers: GameAnswerReveal[];
  leaderboard: GameScore[];
  winners: GameScore[];
  wheel_spin_index?: number | null;
  wheel_spun_at?: string | null;
  reveal_started_at?: string | null;
};

export function spinGameWheel(sessionId: string, questionId: string): Promise<GameSessionDetail> {
  return apiFetch(`/api/v1/games/${encodeURIComponent(sessionId)}/spin`, {
    method: "POST",
    body: JSON.stringify({ question_id: questionId }),
  });
}

export function generateGamePreview(payload: {
  family_id: string;
  category?: string;
  difficulty?: GameDifficulty;
  rounds?: number;
  topic_hint?: string | null;
  avoid_titles?: string[];
  require_different_mechanic?: boolean;
  estimated_duration_minutes?: number | null;
  participant_count?: number | null;
  host_personality?: HostPersonality;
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
  game_type?: string;
  difficulty: GameDifficulty;
  estimated_duration_minutes?: number;
  max_participants?: number;
  participation_modes?: string[];
  objective?: string;
  winning_conditions?: string;
  scoring_model?: string;
  materials?: string[];
  host_personality?: HostPersonality;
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

export function leaveGameSession(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/leave`, {
    method: "POST",
  });
}

export function togglePauseGame(sessionId: string, paused?: boolean): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/pause`, {
    method: "POST",
    body: JSON.stringify(paused === undefined ? {} : { paused }),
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
  payload:
    | number
    | {
      selected_option_index?: number | null;
      response_text?: string | null;
      target_user_id?: string | null;
    },
): Promise<GameSessionDetail> {
  const body =
    typeof payload === "number"
      ? { question_id: questionId, selected_option_index: payload }
      : { question_id: questionId, ...payload };
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/answer`, {
    method: "POST",
    body: JSON.stringify(body),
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

export function rematchGameSession(sessionId: string): Promise<GameSessionDetail> {
  return apiFetch<GameSessionDetail>(`/api/v1/games/${encodeURIComponent(sessionId)}/rematch`, {
    method: "POST",
  });
}

export type StoryProposal = {
  action: "create" | "continue";
  story_id?: string | null;
  title: string;
  premise: string;
  genre: string;
  tone: string;
  chapter_number: number;
  content: string;
  twist_prompt?: string | null;
  is_fictional: boolean;
  ready_to_confirm: boolean;
};

export type AssistantExecuteResult = {
  proposal_id: string;
  experience_type: string;
  execution_status: string;
  message: string;
  created_id: string;
  navigation_target: string;
};

export type ExperiencePreferences = {
  user_id: string;
  family_id: string;
  preferred_language: string;
  interests: string[];
  favorite_games: string[];
  favorite_activities: string[];
  preferred_categories: string[];
  communication_style: "warm" | "playful" | "concise";
  storytelling_preferences: string[];
  preferred_duration_minutes: number;
  participation_mode: "in_person" | "remote" | "hybrid";
  proactive_enabled: boolean;
  suggestion_frequency: "low" | "balanced" | "frequent";
  quiet_hours_start?: string | null;
  quiet_hours_end?: string | null;
  notification_opt_in: boolean;
  cooldown_hours: number;
  timezone?: string;
  proactive_paused_until?: string | null;
  max_daily_proactive?: number;
  max_weekly_proactive?: number;
};

export type ProactiveSuggestionItem = {
  suggestion_key: string;
  trigger_type?: string;
  priority?: number;
  experience_type: "activity" | "game" | "story" | "catchup";
  title: string;
  message: string;
  rationale: string;
  suggested_prompt: string;
  is_fictional: boolean;
};

export type AssistantConversationSummary = {
  id: string;
  family_id: string;
  family_name: string;
  status: "active" | "paused" | "archived";
  unread_count: number;
  active_proposal_id?: string | null;
  active_trigger_type?: string | null;
  last_message_preview?: string | null;
  last_message_at?: string | null;
  last_read_at?: string | null;
};

export type AssistantDirectMessage = {
  id: string;
  conversation_id: string;
  family_id: string;
  sender_type: "assistant" | "user";
  sender_name: string;
  content: string;
  trigger_type?: string | null;
  suggestion_key?: string | null;
  experience_type?: string | null;
  proposal_id?: string | null;
  action_target?: string | null;
  metadata_json?: Record<string, unknown> | null;
  delivery_status: "scheduled" | "delivered" | "read" | "dismissed" | "replied";
  read_at?: string | null;
  created_at: string;
};

export type AssistantDirectReplyResult = {
  conversation: AssistantConversationSummary;
  user_message: AssistantDirectMessage;
  assistant_message: AssistantDirectMessage;
  proposal_id?: string | null;
  navigation_target?: string | null;
  execution_status?: string | null;
};

export type ProactiveSuggestionResponse = {
  family_id: string;
  suggestion?: ProactiveSuggestionItem | null;
  suppressed_reason?: string | null;
};

export function executeAssistantProposal(payload: {
  proposal_id: string;
  invited_user_ids?: string[];
  activity_date?: string;
  title?: string;
}): Promise<AssistantExecuteResult> {
  return apiFetch<AssistantExecuteResult>("/api/v1/assistant/execute", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getExperiencePreferences(familyId: string): Promise<ExperiencePreferences> {
  return apiFetch<ExperiencePreferences>(
    `/api/v1/assistant/preferences?family_id=${encodeURIComponent(familyId)}`,
  );
}

export function updateExperiencePreferences(
  payload: Partial<Omit<ExperiencePreferences, "user_id">> & { family_id: string },
): Promise<ExperiencePreferences> {
  return apiFetch<ExperiencePreferences>("/api/v1/assistant/preferences", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function getProactiveSuggestion(
  familyId: string,
  timezone?: string,
): Promise<ProactiveSuggestionResponse> {
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return apiFetch<ProactiveSuggestionResponse>(
    `/api/v1/assistant/proactive?family_id=${encodeURIComponent(familyId)}&timezone=${encodeURIComponent(tz)}`,
  );
}

export function sendProactiveFeedback(payload: {
  family_id: string;
  suggestion_key: string;
  experience_type: "activity" | "game" | "story" | "catchup";
  trigger_type?: string;
  title: string;
  rationale?: string;
  action: "accepted" | "dismissed" | "snoozed";
  snooze_hours?: number;
  feedback_rating?: "useful" | "not_useful";
}): Promise<{ status: string; suggestion_key: string }> {
  return apiFetch<{ status: string; suggestion_key: string }>("/api/v1/assistant/proactive/feedback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listProactiveConversations(): Promise<AssistantConversationSummary[]> {
  return apiFetch<AssistantConversationSummary[]>("/api/v1/assistant/proactive/conversations");
}

export function getProactiveConversationMessages(
  familyId: string,
  markRead = false,
): Promise<AssistantDirectMessage[]> {
  return apiFetch<AssistantDirectMessage[]>(
    `/api/v1/assistant/proactive/conversations/${encodeURIComponent(familyId)}/messages?mark_read=${markRead ? "true" : "false"}`,
  );
}

export function replyToProactiveConversation(
  familyId: string,
  content: string,
  timezone?: string,
): Promise<AssistantDirectReplyResult> {
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return apiFetch<AssistantDirectReplyResult>(
    `/api/v1/assistant/proactive/conversations/${encodeURIComponent(familyId)}/reply`,
    {
      method: "POST",
      body: JSON.stringify({ content, timezone: tz }),
    },
  );
}

export function markProactiveConversationRead(familyId: string): Promise<AssistantConversationSummary> {
  return apiFetch<AssistantConversationSummary>(
    `/api/v1/assistant/proactive/conversations/${encodeURIComponent(familyId)}/read`,
    { method: "POST" },
  );
}

export function deliverProactiveCheckin(
  familyId: string,
  timezone?: string,
): Promise<{ delivered: boolean; message?: AssistantDirectMessage | null; suppressed_reason?: string | null }> {
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return apiFetch<{ delivered: boolean; message?: AssistantDirectMessage | null; suppressed_reason?: string | null }>(
    `/api/v1/assistant/proactive/deliver?family_id=${encodeURIComponent(familyId)}&timezone=${encodeURIComponent(tz)}`,
    { method: "POST" },
  );
}

export function pauseProactiveCompanion(
  familyId: string,
  paused: boolean,
  pauseHours?: number,
): Promise<{ paused: boolean; proactive_paused_until?: string | null }> {
  return apiFetch<{ paused: boolean; proactive_paused_until?: string | null }>(
    "/api/v1/assistant/proactive/pause",
    {
      method: "POST",
      body: JSON.stringify({ family_id: familyId, paused, pause_hours: pauseHours }),
    },
  );
}

export function startNewAssistantSession(familyId: string): Promise<{ status: string; conversation_id: string }> {
  return apiFetch<{ status: string; conversation_id: string }>(
    `/api/v1/assistant/proactive/conversations/${encodeURIComponent(familyId)}/new-session`,
    { method: "POST" },
  );
}

export type UserLookupResult = {
  id: string;
  username?: string | null;
  full_name: string;
  avatar_url?: string | null;
  is_self: boolean;
};

export function lookupUserById(userId: string): Promise<UserLookupResult> {
  return apiFetch<UserLookupResult>(
    `/api/profiles/lookup?user_id=${encodeURIComponent(userId.trim())}`,
  );
}

export type StoryChapter = {
  id: string;
  chapter_number: number;
  author_user_id?: string | null;
  author_name: string;
  is_ai_generated: boolean;
  content: string;
  twist_prompt?: string | null;
  created_at?: string | null;
};

export type StoryRecord = {
  id: string;
  family_id: string;
  title: string;
  premise: string;
  genre: string;
  tone: string;
  status: string;
  created_by: string;
  created_at?: string | null;
  chapters: StoryChapter[];
};

export function listFamilyStories(familyId: string): Promise<StoryRecord[]> {
  return apiFetch<StoryRecord[]>(
    `/api/v1/assistant/stories?family_id=${encodeURIComponent(familyId)}`,
  );
}

export function contributeToStory(
  storyId: string,
  payload: {
    content: string;
    twist_prompt?: string | null;
    generate_ai_continuation?: boolean;
  },
): Promise<StoryRecord> {
  return apiFetch<StoryRecord>(
    `/api/v1/assistant/stories/${encodeURIComponent(storyId)}/contribute`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export type ProactiveHomeBrief = {
  family_id?: string | null;
  family_name?: string | null;
  total_unread_messages: number;
  upcoming_activity_title?: string | null;
  upcoming_activity_date?: string | null;
  proactive_suggestion?: ProactiveSuggestionItem | null;
  headline: string;
  primary_action: "catchup" | "messages" | "game" | "activity" | "assistant";
  dismiss_key: string;
  suppressed_reason?: string | null;
};

export function getProactiveHomeBrief(timezone?: string): Promise<ProactiveHomeBrief> {
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return apiFetch<ProactiveHomeBrief>(
    `/api/v1/assistant/proactive/home-brief?timezone=${encodeURIComponent(tz)}`,
  );
}

export type ShareExperienceResult = {
  shared: boolean;
  conversation_id: string;
  message_id: string;
  conversation_title: string;
};

export function shareExperienceToGroup(
  familyId: string,
  content: string,
  conversationId?: string | null,
): Promise<ShareExperienceResult> {
  return apiFetch<ShareExperienceResult>("/api/v1/assistant/proactive/share-to-group", {
    method: "POST",
    body: JSON.stringify({
      family_id: familyId,
      content,
      conversation_id: conversationId ?? null,
      confirmed: true,
    }),
  });
}

export type BondingInsights = {
  family_id: string;
  consent_enabled: boolean;
  activities_joined: number;
  games_played: number;
  stories_contributed: number;
  suggestions_accepted: number;
  suggestions_dismissed: number;
  encouragement_note: string;
};

export function getBondingInsights(familyId: string): Promise<BondingInsights> {
  return apiFetch<BondingInsights>(
    `/api/v1/assistant/bonding/insights?family_id=${encodeURIComponent(familyId)}`,
  );
}

export type ActivityPoll = {
  id: string;
  kind: "date" | "location";
  question: string;
  options: string[];
  counts: number[];
  my_vote: number | null;
};

export function listActivityPolls(activityId: string): Promise<ActivityPoll[]> {
  return apiFetch(`/api/v1/activities/${encodeURIComponent(activityId)}/polls`);
}

export function createActivityPoll(activityId: string, payload: Pick<ActivityPoll, "kind" | "question" | "options">): Promise<ActivityPoll> {
  return apiFetch(`/api/v1/activities/${encodeURIComponent(activityId)}/polls`, {
    method: "POST", body: JSON.stringify(payload),
  });
}

export function voteActivityPoll(activityId: string, pollId: string, optionIndex: number): Promise<ActivityPoll[]> {
  return apiFetch(`/api/v1/activities/${encodeURIComponent(activityId)}/polls/${encodeURIComponent(pollId)}/vote`, {
    method: "PUT", body: JSON.stringify({ option_index: optionIndex }),
  });
}
