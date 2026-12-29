import { getMemberById } from "../data/demoFamily";
import type { ChatMessage } from "../data/demoFamily";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

export type CatchUpMode = "quick" | "detailed" | "important";
export type CatchUpPeriod = "today" | "yesterday" | "last_7_days" | "since_last_visit" | "all_recent";

export type CatchUpMessagePayload = {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_relation?: string;
  timestamp: string;
  text: string;
  attachment_summary?: string;
};

export type GroundedItem = {
  text: string;
  source_message_ids: string[];
};

export type TopicTimelineItem = {
  topic: string;
  timeframe: string;
  summary: string;
  source_message_ids: string[];
};

export type AttributedStatement = {
  speaker: string;
  statement: string;
  source_message_ids: string[];
};

export type KeyHighlightItem = {
  title: string;
  summary: string;
  participants: string[];
  date_or_time?: string | null;
  source_message_ids: string[];
};

export type DecisionStructuredItem = {
  text: string;
  status: "confirmed" | "suggestion";
  source_message_ids: string[];
};

export type ActionItemStructured = {
  task: string;
  assigned_to?: string | null;
  due_date?: string | null;
  source_message_ids: string[];
};

export type UpcomingPlanItem = {
  title: string;
  date_or_time?: string | null;
  location?: string | null;
  source_message_ids: string[];
};

export type FamilyMomentItem = {
  text: string;
  participants: string[];
  source_message_ids: string[];
};

export type CatchUpSummaryResponse = {
  mode: CatchUpMode;
  conversation_id: string;
  conversation_title: string;
  analyzed_message_count: number;
  unread_message_count?: number;
  read_message_count?: number;
  period_used?: string;
  is_all_caught_up?: boolean;
  empty_history?: boolean;
  cached?: boolean;
  simulated_unread_count?: number | null;
  period_label?: string;
  batches_processed?: number;
  is_fallback?: boolean;
  headline: string;
  summary: string;
  key_highlights?: KeyHighlightItem[];
  structured_decisions?: DecisionStructuredItem[];
  action_items?: ActionItemStructured[];
  upcoming_plans?: UpcomingPlanItem[];
  family_moments?: FamilyMomentItem[];
  topics: TopicTimelineItem[];
  family_updates?: GroundedItem[];
  decisions: GroundedItem[];
  pending_matters?: GroundedItem[];
  important_dates?: GroundedItem[];
  who_said_what?: AttributedStatement[];
  missed_highlights?: GroundedItem[];
  suggested_followups?: string[];
  upcoming_events: GroundedItem[];
  announcements: GroundedItem[];
  tasks_for_user: GroundedItem[];
  questions_for_user: GroundedItem[];
  model_used: string;
};

export type CatchUpAskResponse = {
  question: string;
  answer: string;
  found_in_messages: boolean;
  source_message_ids: string[];
  model_used: string;
};

export function serializeMessagesForAI(messages: ChatMessage[]): CatchUpMessagePayload[] {
  return messages.map((msg) => {
    const sender = getMemberById(msg.senderId);
    let attachmentSummary: string | undefined;
    if (msg.attachment?.kind === "image") {
      attachmentSummary = msg.attachment.caption
        ? `Photo: ${msg.attachment.caption}`
        : "Shared a photo";
    } else if (msg.attachment?.kind === "voice") {
      attachmentSummary = msg.attachment.transcript
        ? `Voice note (${msg.attachment.durationSec}s): ${msg.attachment.transcript}`
        : `Voice note (${msg.attachment.durationSec}s)`;
    }

    return {
      id: msg.id,
      sender_id: msg.senderId,
      sender_name: sender.name,
      sender_relation: sender.relation,
      timestamp: msg.timestamp,
      text: msg.text,
      attachment_summary: attachmentSummary,
    };
  });
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const err = (await response.json()) as { detail?: string };
      if (err?.detail) detail = err.detail;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(detail);
  }

  return response.json() as Promise<T>;
}

export function fetchCatchUpSummary(params: {
  conversationId: string;
  conversationTitle: string;
  mode: CatchUpMode;
  userName: string;
  daysAway: number;
  simulatedUnreadCount?: number;
  messages: ChatMessage[];
}): Promise<CatchUpSummaryResponse> {
  return postJson<CatchUpSummaryResponse>("/api/v1/catchup/summary", {
    conversation_id: params.conversationId,
    conversation_title: params.conversationTitle,
    mode: params.mode,
    user_name: params.userName,
    days_away: params.daysAway,
    simulated_unread_count: params.simulatedUnreadCount,
    messages: serializeMessagesForAI(params.messages),
  });
}

export function askCatchUpQuestion(params: {
  conversationId: string;
  conversationTitle: string;
  question: string;
  userName: string;
  messages: ChatMessage[];
}): Promise<CatchUpAskResponse> {
  return postJson<CatchUpAskResponse>("/api/v1/catchup/ask", {
    conversation_id: params.conversationId,
    conversation_title: params.conversationTitle,
    question: params.question,
    user_name: params.userName,
    messages: serializeMessagesForAI(params.messages),
  });
}
