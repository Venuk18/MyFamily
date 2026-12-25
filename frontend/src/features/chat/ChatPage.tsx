import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  ArrowLeft,
  Baby,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { CURRENT_DEMO_USER_ID, getMemberById } from "../../data/demoFamily";
import type { ChatMessage, Conversation, MessageAttachment } from "../../data/demoFamily";
import { useChatStore } from "../../store/chatStore";

export function ChatPage() {
  const conversations = useChatStore((state) => state.conversations);
  const messagesByConversation = useChatStore((state) => state.messagesByConversation);
  const activeConversationId = useChatStore((state) => state.activeConversationId);
  const highlightedMessageId = useChatStore((state) => state.highlightedMessageId);
  const clearHighlightedMessage = useChatStore((state) => state.clearHighlightedMessage);
  const searchQuery = useChatStore((state) => state.searchQuery);
  const selectConversation = useChatStore((state) => state.selectConversation);
  const setSearchQuery = useChatStore((state) => state.setSearchQuery);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const resetDemo = useChatStore((state) => state.resetDemo);

  const [draft, setDraft] = useState("");
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0];
  const rawMessages = messagesByConversation[activeConversation?.id ?? ""] ?? [];

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleMessages = normalizedQuery
    ? rawMessages.filter((msg) => {
        const sender = getMemberById(msg.senderId);
        return (
          msg.text.toLowerCase().includes(normalizedQuery) ||
          sender.name.toLowerCase().includes(normalizedQuery) ||
          (msg.attachment?.kind === "image" &&
            msg.attachment.caption?.toLowerCase().includes(normalizedQuery)) ||
          (msg.attachment?.kind === "voice" &&
            msg.attachment.transcript?.toLowerCase().includes(normalizedQuery))
        );
      })
    : rawMessages;

  useEffect(() => {
    if (highlightedMessageId) {
      setMobileShowThread(true);
      const target = document.getElementById(`chat-msg-${highlightedMessageId}`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      const timer = window.setTimeout(() => clearHighlightedMessage(), 4000);
      return () => window.clearTimeout(timer);
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeConversation?.id, rawMessages.length, highlightedMessageId, clearHighlightedMessage]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordingSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const groupConversations = conversations.filter((c) => c.type === "group");
  const directConversations = conversations.filter((c) => c.type === "direct");

  function handleSelectConversation(convId: string) {
    selectConversation(convId, true);
    setMobileShowThread(true);
  }

  function handleImageSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  function handleToggleRecording() {
    if (isRecording) {
      const duration = Math.max(2, recordingSec);
      setIsRecording(false);
      setRecordingSec(0);
      sendMessage("", {
        kind: "voice",
        durationSec: duration,
        transcript: "Voice note from Arjun",
      });
    } else {
      setRecordingSec(0);
      setIsRecording(true);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() && !pendingImage) return;

    const attachment: MessageAttachment | undefined = pendingImage
      ? { kind: "image", url: pendingImage, caption: draft.trim() || undefined }
      : undefined;

    sendMessage(pendingImage ? "" : draft, attachment);
    setDraft("");
    setPendingImage(null);
  }

  return (
    <div className="chat-workspace">
      <aside className={`chat-sidebar-pane ${mobileShowThread ? "chat-pane-hidden-mobile" : ""}`}>
        <div className="chat-sidebar-head">
          <div>
            <h2>Family Chat</h2>
            <small>The Sharma Family</small>
          </div>
          <button
            type="button"
            className="icon-button"
            title="Reset demo conversations"
            aria-label="Reset demo conversations"
            onClick={resetDemo}
          >
            <RotateCcw size={16} />
          </button>
        </div>

        <div className="chat-search-box">
          <Search size={15} />
          <input
            type="search"
            placeholder="Search messages or senders..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search messages"
          />
          {searchQuery && (
            <button
              type="button"
              className="chat-search-clear"
              aria-label="Clear search"
              onClick={() => setSearchQuery("")}
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="chat-list-scroll">
          <div className="chat-section-label">FAMILY GROUPS</div>
          {groupConversations.map((conv) => (
            <ConversationListItem
              key={conv.id}
              conversation={conv}
              lastMessage={messagesByConversation[conv.id]?.slice(-1)[0]}
              active={conv.id === activeConversation?.id}
              onClick={() => handleSelectConversation(conv.id)}
            />
          ))}

          <div className="chat-section-label">DIRECT MESSAGES</div>
          {directConversations.map((conv) => (
            <ConversationListItem
              key={conv.id}
              conversation={conv}
              lastMessage={messagesByConversation[conv.id]?.slice(-1)[0]}
              active={conv.id === activeConversation?.id}
              onClick={() => handleSelectConversation(conv.id)}
            />
          ))}
        </div>
      </aside>

      <section className={`chat-thread-pane ${!mobileShowThread ? "chat-pane-hidden-mobile" : ""}`}>
        {activeConversation && (
          <>
            <header className="chat-thread-header">
              <button
                type="button"
                className="icon-button chat-back-mobile"
                aria-label="Back to conversations"
                onClick={() => setMobileShowThread(false)}
              >
                <ArrowLeft size={18} />
              </button>
              <ConversationBadge iconKey={activeConversation.iconKey} />
              <div className="chat-thread-title">
                <strong>{activeConversation.title}</strong>
                <span>
                  {activeConversation.subtitle} · {activeConversation.memberIds.length} members
                </span>
              </div>
              <Link to="/demo/catch-up" className="button button-outline chat-catchup-btn">
                <Sparkles size={14} /> Catch-Up AI
              </Link>
            </header>

            <div className="chat-messages-scroll">
              {visibleMessages.length === 0 ? (
                <div className="chat-empty-state">
                  <MessageCircle size={24} />
                  <p>
                    {normalizedQuery
                      ? `No messages matching "${searchQuery}" in ${activeConversation.title}.`
                      : "No messages yet. Say hello to your family!"}
                  </p>
                </div>
              ) : (
                visibleMessages.map((msg) => {
                  const sender = getMemberById(msg.senderId);
                  const isMine = msg.senderId === CURRENT_DEMO_USER_ID;

                  return (
                    <div
                      key={msg.id}
                      id={`chat-msg-${msg.id}`}
                      className={highlightedMessageId === msg.id ? "chat-msg-highlighted" : undefined}
                    >
                      {msg.dayLabel && (
                        <div className="chat-day-divider">
                          <span>{msg.dayLabel}</span>
                        </div>
                      )}
                      <div className={`chat-bubble-row ${isMine ? "chat-bubble-mine" : ""}`}>
                        {!isMine && (
                          <span className={`avatar ${sender.avatarTone}`} title={sender.name}>
                            {sender.initials}
                          </span>
                        )}
                        <div className={`chat-bubble ${isMine ? "chat-bubble-out" : "chat-bubble-in"}`}>
                          {!isMine && (
                            <div className="chat-sender-name">
                              {sender.name} <small>{sender.relation}</small>
                            </div>
                          )}

                          {msg.attachment?.kind === "image" && (
                            <div className="chat-image-wrap">
                              <img src={msg.attachment.url} alt={msg.attachment.caption || "Shared family photo"} />
                              {msg.attachment.caption && <p>{msg.attachment.caption}</p>}
                            </div>
                          )}

                          {msg.attachment?.kind === "voice" && (
                            <div className="chat-voice-note">
                              <button
                                type="button"
                                className="voice-play-btn"
                                aria-label={playingVoiceId === msg.id ? "Pause voice note" : "Play voice note"}
                                onClick={() =>
                                  setPlayingVoiceId((curr) => (curr === msg.id ? null : msg.id))
                                }
                              >
                                {playingVoiceId === msg.id ? <Pause size={14} /> : <Play size={14} />}
                              </button>
                              <div className="voice-bars" aria-hidden="true">
                                <span /><span /><span /><span /><span /><span /><span /><span />
                              </div>
                              <span className="voice-duration">0:{String(msg.attachment.durationSec).padStart(2, "0")}</span>
                            </div>
                          )}

                          {msg.attachment?.kind === "voice" && msg.attachment.transcript && (
                            <p className="voice-transcript">“{msg.attachment.transcript}”</p>
                          )}

                          {msg.text && <p className="chat-message-text">{msg.text}</p>}

                          <div className="chat-message-time">{msg.timestamp}</div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {pendingImage && (
              <div className="chat-pending-attachment">
                <img src={pendingImage} alt="Selected preview" />
                <span>Photo ready to send</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Remove attached photo"
                  onClick={() => setPendingImage(null)}
                >
                  <X size={15} />
                </button>
              </div>
            )}

            <form className="chat-composer" onSubmit={handleSubmit}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleImageSelect}
              />
              <button
                type="button"
                className="icon-button"
                title="Attach photo"
                aria-label="Attach photo"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={18} />
              </button>

              <button
                type="button"
                className={`icon-button ${isRecording ? "recording-active" : ""}`}
                title={isRecording ? "Stop and send voice note" : "Record voice note"}
                aria-label={isRecording ? "Stop and send voice note" : "Record voice note"}
                onClick={handleToggleRecording}
              >
                {isRecording ? <Square size={16} /> : <Mic size={18} />}
              </button>

              <input
                type="text"
                className="chat-composer-input"
                placeholder={
                  isRecording
                    ? `Recording voice note (${recordingSec}s)... tap stop to send`
                    : `Message ${activeConversation.title}...`
                }
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={isRecording}
              />

              <button
                type="submit"
                className="button button-dark chat-send-btn"
                disabled={isRecording || (!draft.trim() && !pendingImage)}
              >
                <Send size={15} />
                <span>Send</span>
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

function ConversationListItem({
  conversation,
  lastMessage,
  active,
  onClick,
}: {
  conversation: Conversation;
  lastMessage?: ChatMessage;
  active: boolean;
  onClick: () => void;
}) {
  const lastSender = lastMessage ? getMemberById(lastMessage.senderId).shortName : "";
  const previewText = lastMessage
    ? lastMessage.text ||
      (lastMessage.attachment?.kind === "image"
        ? "Shared a photo"
        : lastMessage.attachment?.kind === "voice"
          ? "Sent a voice note"
          : "")
    : conversation.subtitle;

  return (
    <button
      type="button"
      className={`chat-list-item ${active ? "chat-list-item-active" : ""}`}
      onClick={onClick}
    >
      <ConversationBadge iconKey={conversation.iconKey} />
      <div className="chat-list-copy">
        <div className="chat-list-top">
          <strong>{conversation.title}</strong>
          {conversation.unreadCount > 0 && (
            <span className="chat-unread-pill">{conversation.unreadCount}</span>
          )}
        </div>
        <span>{lastSender ? `${lastSender}: ${previewText}` : previewText}</span>
      </div>
    </button>
  );
}

function ConversationBadge({ iconKey }: { iconKey: Conversation["iconKey"] }) {
  if (iconKey === "family") {
    return (
      <div className="conversation-icon conversation-family">
        <UsersRound size={18} />
      </div>
    );
  }
  if (iconKey === "cousins" || iconKey === "siblings") {
    return (
      <div className="conversation-icon conversation-cousins">
        <Baby size={18} />
      </div>
    );
  }
  if (iconKey === "direct") {
    return (
      <div className="conversation-icon conversation-parents">
        <Heart size={17} />
      </div>
    );
  }
  return (
    <div className="conversation-icon conversation-family">
      <Users size={18} />
    </div>
  );
}
