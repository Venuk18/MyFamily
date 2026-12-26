import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  HelpCircle,
  ListChecks,
  Loader2,
  Megaphone,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { CURRENT_DEMO_USER_ID, getMemberById } from "../../data/demoFamily";
import type { ChatMessage } from "../../data/demoFamily";
import { askCatchUpQuestion, fetchCatchUpSummary } from "../../services/catchupService";
import type {
  CatchUpAskResponse,
  CatchUpMode,
  CatchUpSummaryResponse,
  GroundedItem,
} from "../../services/catchupService";
import { useChatStore } from "../../store/chatStore";

type ActiveTab = CatchUpMode | "ask";

const SUGGESTED_QUESTIONS = [
  "Did everyone agree to the new date?",
  "What did Dad ask me to do?",
  "Is there any upcoming family event?",
  "What happened while I was away?",
];

export function CatchUpPage() {
  const navigate = useNavigate();
  const conversations = useChatStore((state) => state.conversations);
  const messagesByConversation = useChatStore((state) => state.messagesByConversation);
  const activeConversationId = useChatStore((state) => state.activeConversationId);
  const selectConversation = useChatStore((state) => state.selectConversation);
  const focusMessage = useChatStore((state) => state.focusMessage);

  const [selectedConvId, setSelectedConvId] = useState<string>(
    activeConversationId || conversations[0]?.id || "main-family",
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>("quick");
  const [questionInput, setQuestionInput] = useState("");
  const [qaHistory, setQaHistory] = useState<CatchUpAskResponse[]>([]);

  const currentUser = getMemberById(CURRENT_DEMO_USER_ID);
  const selectedConversation =
    conversations.find((c) => c.id === selectedConvId) ?? conversations[0];
  const messages: ChatMessage[] = messagesByConversation[selectedConversation?.id ?? ""] ?? [];
  const daysAway = 3;
  const simulatedUnread = selectedConversation?.unreadCount ?? 0;

  const summaryMutation = useMutation({
    mutationFn: (mode: CatchUpMode) =>
      fetchCatchUpSummary({
        conversationId: selectedConversation.id,
        conversationTitle: selectedConversation.title,
        mode,
        userName: currentUser.name,
        daysAway,
        simulatedUnreadCount: simulatedUnread,
        messages,
      }),
  });

  const askMutation = useMutation({
    mutationFn: (question: string) =>
      askCatchUpQuestion({
        conversationId: selectedConversation.id,
        conversationTitle: selectedConversation.title,
        question,
        userName: currentUser.name,
        messages,
      }),
    onSuccess: (data) => {
      setQaHistory((prev) => [data, ...prev]);
      setQuestionInput("");
    },
  });

  useEffect(() => {
    if (activeTab !== "ask" && messages.length > 0) {
      summaryMutation.mutate(activeTab);
    }
    // Trigger fresh summary when switching conversation or summary tab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConvId, activeTab]);

  function handleSelectConversation(convId: string) {
    setSelectedConvId(convId);
    selectConversation(convId, false);
    setQaHistory([]);
    summaryMutation.reset();
    askMutation.reset();
  }

  function handleNavigateToSource(messageId: string) {
    if (!selectedConversation) return;
    focusMessage(selectedConversation.id, messageId);
    navigate("/demo/chat");
  }

  function handleAskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = questionInput.trim();
    if (!trimmed || messages.length === 0) return;
    askMutation.mutate(trimmed);
  }

  const messageMap = new Map(messages.map((m) => [m.id, m]));
  const summaryData: CatchUpSummaryResponse | undefined = summaryMutation.data;

  return (
    <div className="catchup-page">
      <header className="catchup-hero">
        <div className="catchup-hero-top">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> FAMILY CATCH-UP AI · SARVAM AI
            </div>
            <h1>Welcome back, {currentUser.name.split(" ")[0]}!</h1>
            <p>
              You were away for <strong>{daysAway} days</strong>. Catch up on decisions, plans, and
              questions meant for you without scrolling through every message.
            </p>
          </div>
          <div className="catchup-stats">
            <div className="stat-chip">
              <strong>{simulatedUnread}</strong>
              <span>
                {simulatedUnread > messages.length
                  ? `simulated unread (${messages.length} sample msgs)`
                  : "unread messages"}
              </span>
            </div>
            <div className="stat-chip">
              <strong>{daysAway} days</strong>
              <span>away from group</span>
            </div>
          </div>
        </div>

        <div className="catchup-controls">
          <label className="catchup-select-wrap">
            <span>Conversation</span>
            <select
              value={selectedConversation?.id ?? ""}
              onChange={(e) => handleSelectConversation(e.target.value)}
              aria-label="Select conversation to catch up on"
            >
              {conversations.map((conv) => (
                <option key={conv.id} value={conv.id}>
                  {conv.title} ({messagesByConversation[conv.id]?.length ?? 0} msgs
                  {conv.unreadCount > 0 ? ` · ${conv.unreadCount} unread` : ""})
                </option>
              ))}
            </select>
          </label>

          <div className="catchup-tabs" role="tablist" aria-label="Catch-Up AI modes">
            {(
              [
                { id: "quick", label: "Quick Catch-Up" },
                { id: "detailed", label: "Detailed Catch-Up" },
                { id: "important", label: "Important Updates" },
                { id: "ask", label: "Ask AI" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`catchup-tab ${activeTab === tab.id ? "catchup-tab-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {messages.length === 0 ? (
        <div className="panel catchup-empty">
          <MessageSquareText size={26} />
          <h3>No messages in {selectedConversation?.title}</h3>
          <p>There are no messages in this conversation yet. Choose another group or start chatting.</p>
        </div>
      ) : activeTab === "ask" ? (
        <section className="catchup-ask-section">
          <div className="panel catchup-panel">
            <div className="panel-heading">
              <div>
                <h3>Ask AI about {selectedConversation?.title}</h3>
              </div>
              <span className="grounding-pill">Grounded in {messages.length} messages</span>
            </div>

            <div className="suggested-questions">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="question-chip"
                  disabled={askMutation.isPending}
                  onClick={() => askMutation.mutate(q)}
                >
                  {q}
                </button>
              ))}
            </div>

            <form className="ask-form" onSubmit={handleAskSubmit}>
              <input
                type="text"
                placeholder="Ask anything about what happened while you were away..."
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                disabled={askMutation.isPending}
              />
              <button
                type="submit"
                className="button button-dark"
                disabled={askMutation.isPending || !questionInput.trim()}
              >
                {askMutation.isPending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                {askMutation.isPending ? "Asking..." : "Ask AI"}
              </button>
            </form>

            {askMutation.isError && (
              <div className="status-banner status-error" role="alert">
                <AlertCircle size={16} />
                <span>
                  {askMutation.error instanceof Error
                    ? askMutation.error.message
                    : "Failed to get an answer from Sarvam AI."}
                </span>
                <button
                  type="button"
                  className="button button-outline retry-btn"
                  onClick={() => {
                    const lastArg = askMutation.variables;
                    if (lastArg) askMutation.mutate(lastArg);
                  }}
                >
                  <RefreshCw size={13} /> Retry
                </button>
              </div>
            )}

            <div className="qa-list">
              {qaHistory.map((item, idx) => (
                <article key={`${item.question}-${idx}`} className="qa-card">
                  <div className="qa-question">Q: {item.question}</div>
                  <p className="qa-answer">{item.answer}</p>
                  <SourceRefList
                    ids={item.source_message_ids}
                    messageMap={messageMap}
                    onSelect={handleNavigateToSource}
                  />
                  <div className="ai-model-tag">Model: {item.model_used}</div>
                </article>
              ))}
            </div>
          </div>
        </section>
      ) : summaryMutation.isPending ? (
        <div className="panel catchup-loading" role="status" aria-live="polite">
          <Loader2 size={24} className="spin" />
          <div>
            <strong>Analyzing {selectedConversation?.title} with Sarvam AI...</strong>
            <span>Reading {messages.length} messages and verifying source references.</span>
          </div>
        </div>
      ) : summaryMutation.isError ? (
        <div className="panel catchup-error-panel" role="alert">
          <AlertCircle size={22} />
          <div>
            <strong>Could not generate Catch-Up summary</strong>
            <p>
              {summaryMutation.error instanceof Error
                ? summaryMutation.error.message
                : "Sarvam AI request failed."}
            </p>
          </div>
          <button
            type="button"
            className="button button-dark"
            onClick={() => summaryMutation.mutate(activeTab)}
          >
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      ) : summaryData ? (
        <div className="catchup-results">
          {summaryData.is_fallback && (
            <div className="status-banner status-error" role="alert">
              <AlertCircle size={16} />
              <span>AI returned an unexpected format twice. You can retry or use Ask AI.</span>
              <button type="button" className="button button-outline retry-btn" onClick={() => summaryMutation.mutate(activeTab)}>
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}
          <section className="panel catchup-overview-panel">
            <div className="panel-heading">
              <div>
                <Sparkles size={16} className="accent-icon" />
                <h3>{summaryData.headline}</h3>
              </div>
              <span className="grounding-pill">
                {summaryData.period_label ?? `${summaryData.analyzed_message_count} messages analyzed`} · {summaryData.model_used}
              </span>
            </div>
            <p className="catchup-summary-copy">{summaryData.summary}</p>
          </section>

          {summaryData.topics.length > 0 && (
            <section className="panel catchup-panel">
              <div className="panel-heading">
                <div>
                  <Clock size={16} className="accent-icon" />
                  <h3>Topic Timeline</h3>
                </div>
              </div>
              <div className="timeline-list">
                {summaryData.topics.map((topic, idx) => (
                  <div key={`${topic.topic}-${idx}`} className="timeline-item">
                    <div className="timeline-head">
                      <strong>{topic.topic}</strong>
                      <span>{topic.timeframe}</span>
                    </div>
                    <p>{topic.summary}</p>
                    <SourceRefList
                      ids={topic.source_message_ids}
                      messageMap={messageMap}
                      onSelect={handleNavigateToSource}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="catchup-cards-grid">
            <GroundedSection
              title="Family Decisions"
              icon={<CheckCircle2 size={16} />}
              items={summaryData.decisions}
              emptyText="No explicit decisions found in this window."
              messageMap={messageMap}
              onSelect={handleNavigateToSource}
            />
            <GroundedSection
              title="Tasks for Arjun"
              icon={<ListChecks size={16} />}
              items={summaryData.tasks_for_user}
              emptyText="No tasks assigned to you in these messages."
              messageMap={messageMap}
              onSelect={handleNavigateToSource}
            />
            <GroundedSection
              title="Questions for You"
              icon={<HelpCircle size={16} />}
              items={summaryData.questions_for_user}
              emptyText="No direct questions waiting for your reply."
              messageMap={messageMap}
              onSelect={handleNavigateToSource}
            />
            <GroundedSection
              title="Upcoming Events & Announcements"
              icon={<Calendar size={16} />}
              items={[...summaryData.upcoming_events, ...summaryData.announcements]}
              emptyText="No events or announcements mentioned."
              messageMap={messageMap}
              onSelect={handleNavigateToSource}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function GroundedSection({
  title,
  icon,
  items,
  emptyText,
  messageMap,
  onSelect,
}: {
  title: string;
  icon: React.ReactNode;
  items: GroundedItem[];
  emptyText: string;
  messageMap: Map<string, ChatMessage>;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="panel catchup-panel">
      <div className="panel-heading">
        <div>
          <span className="accent-icon">{icon}</span>
          <h3>{title}</h3>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="muted-copy">{emptyText}</p>
      ) : (
        <div className="grounded-list">
          {items.map((item, idx) => (
            <div key={idx} className="grounded-item">
              <p>{item.text}</p>
              <SourceRefList
                ids={item.source_message_ids}
                messageMap={messageMap}
                onSelect={onSelect}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function SourceRefList({
  ids,
  messageMap,
  onSelect,
}: {
  ids: string[];
  messageMap: Map<string, ChatMessage>;
  onSelect: (id: string) => void;
}) {
  if (!ids.length) return null;
  return (
    <div className="source-refs">
      {ids.map((id) => {
        const msg = messageMap.get(id);
        const sender = msg ? getMemberById(msg.senderId).shortName : id;
        const snippet = msg?.text
          ? msg.text.slice(0, 44) + (msg.text.length > 44 ? "…" : "")
          : msg?.attachment?.kind === "voice"
            ? "Voice note"
            : "Photo";

        return (
          <button
            key={id}
            type="button"
            className="source-ref-chip"
            title={msg ? `${sender} (${msg.timestamp}): ${msg.text}` : `Open message ${id}`}
            onClick={() => onSelect(id)}
          >
            <Megaphone size={11} />
            <span>
              {sender}: “{snippet}”
            </span>
            <ArrowUpRight size={11} />
          </button>
        );
      })}
    </div>
  );
}
