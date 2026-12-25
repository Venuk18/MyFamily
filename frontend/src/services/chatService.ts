import {
  INITIAL_CONVERSATIONS,
  INITIAL_MESSAGES,
} from "../data/demoFamily";
import type { ChatMessage, Conversation, MessageAttachment } from "../data/demoFamily";

const STORAGE_KEY_CONVERSATIONS = "myfamily.demo.conversations.v1";
const STORAGE_KEY_MESSAGES = "myfamily.demo.messages.v1";

export type ChatSnapshot = {
  conversations: Conversation[];
  messagesByConversation: Record<string, ChatMessage[]>;
};

/**
 * Clean abstraction over local demo storage.
 * Can be swapped for FastAPI/Supabase endpoints in a later phase without touching UI components.
 */
export const chatService = {
  loadSnapshot(): ChatSnapshot {
    try {
      const rawConvs = window.localStorage.getItem(STORAGE_KEY_CONVERSATIONS);
      const rawMsgs = window.localStorage.getItem(STORAGE_KEY_MESSAGES);
      if (rawConvs && rawMsgs) {
        return {
          conversations: JSON.parse(rawConvs) as Conversation[],
          messagesByConversation: JSON.parse(rawMsgs) as Record<string, ChatMessage[]>,
        };
      }
    } catch {
      // Fall back to initial demo data if storage is unavailable or corrupted
    }
    return {
      conversations: INITIAL_CONVERSATIONS,
      messagesByConversation: INITIAL_MESSAGES,
    };
  },

  saveSnapshot(snapshot: ChatSnapshot): void {
    try {
      window.localStorage.setItem(STORAGE_KEY_CONVERSATIONS, JSON.stringify(snapshot.conversations));
      window.localStorage.setItem(STORAGE_KEY_MESSAGES, JSON.stringify(snapshot.messagesByConversation));
    } catch {
      // Ignore quota/storage errors in demo mode
    }
  },

  resetDemoData(): ChatSnapshot {
    const fresh: ChatSnapshot = {
      conversations: INITIAL_CONVERSATIONS,
      messagesByConversation: INITIAL_MESSAGES,
    };
    this.saveSnapshot(fresh);
    return fresh;
  },

  createOutgoingMessage(
    conversationId: string,
    senderId: string,
    text: string,
    attachment?: MessageAttachment,
  ): ChatMessage {
    const now = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date());

    return {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      conversationId,
      senderId,
      text,
      timestamp: `Today · ${now}`,
      attachment,
    };
  },
};
