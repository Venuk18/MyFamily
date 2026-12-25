import { create } from "zustand";
import { CURRENT_DEMO_USER_ID } from "../data/demoFamily";
import type { ChatMessage, Conversation, MessageAttachment } from "../data/demoFamily";
import { chatService } from "../services/chatService";

type ChatState = {
  conversations: Conversation[];
  messagesByConversation: Record<string, ChatMessage[]>;
  activeConversationId: string;
  highlightedMessageId: string | null;
  searchQuery: string;
  selectConversation: (conversationId: string, markRead?: boolean) => void;
  focusMessage: (conversationId: string, messageId: string) => void;
  clearHighlightedMessage: () => void;
  setSearchQuery: (query: string) => void;
  sendMessage: (text: string, attachment?: MessageAttachment) => void;
  resetDemo: () => void;
};

const initialSnapshot = chatService.loadSnapshot();

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: initialSnapshot.conversations,
  messagesByConversation: initialSnapshot.messagesByConversation,
  activeConversationId: initialSnapshot.conversations[0]?.id ?? "main-family",
  highlightedMessageId: null,
  searchQuery: "",

  selectConversation: (conversationId, markRead = true) => {
    const { conversations, messagesByConversation } = get();
    const updatedConversations = markRead
      ? conversations.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
      : conversations;

    if (markRead) {
      chatService.saveSnapshot({
        conversations: updatedConversations,
        messagesByConversation,
      });
    }

    set({
      activeConversationId: conversationId,
      highlightedMessageId: null,
      conversations: updatedConversations,
    });
  },

  focusMessage: (conversationId, messageId) => {
    get().selectConversation(conversationId, true);
    set({ highlightedMessageId: messageId });
  },

  clearHighlightedMessage: () => set({ highlightedMessageId: null }),

  setSearchQuery: (query) => set({ searchQuery: query }),

  sendMessage: (text, attachment) => {
    const trimmed = text.trim();
    if (!trimmed && !attachment) return;

    const { activeConversationId, conversations, messagesByConversation } = get();
    const newMessage = chatService.createOutgoingMessage(
      activeConversationId,
      CURRENT_DEMO_USER_ID,
      trimmed,
      attachment,
    );

    const nextMessagesByConversation = {
      ...messagesByConversation,
      [activeConversationId]: [...(messagesByConversation[activeConversationId] ?? []), newMessage],
    };

    chatService.saveSnapshot({
      conversations,
      messagesByConversation: nextMessagesByConversation,
    });

    set({ messagesByConversation: nextMessagesByConversation });
  },

  resetDemo: () => {
    const fresh = chatService.resetDemoData();
    set({
      conversations: fresh.conversations,
      messagesByConversation: fresh.messagesByConversation,
      activeConversationId: fresh.conversations[0]?.id ?? "main-family",
      searchQuery: "",
    });
  },
}));
