import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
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
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  authorizedCatchUpAsk,
  authorizedCatchUpSummary,
  listConversationMessages,
  listMyConversations,
} from "../lib/api";
import type { MessageRecord } from "../lib/api";
import type {
  CatchUpAskResponse,
  CatchUpMode,
  CatchUpSummaryResponse,
  GroundedItem,
} from "../services/catchupService";

type ActiveTab = CatchUpMode | "ask";

const SUGGESTED_QUESTIONS = [
  "Did everyone agree to the new date?",
  "Is there any task assigned to me?",
  "What decisions were made?",
  "What happened recently?",
];

export function RealCatchUpPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialConv = searchParams.get("conv") ?? "";

  const conversationsQuery = useQuery({
    queryKey: ["real-conversations"],
    queryFn: listMyConversations,
  });

  const conversations = conversationsQuery.data ?? [];
  const [selectedConvId, setSelectedConvId] = useState(initialConv);
  const [activeTab, setActiveTab] = useState<ActiveTab>("quick");
  const [questionInput, setQuestionInput] = useState("");
  const [qaHistory, setQaHistory] = useState<CatchUpAskResponse[]>([]);

  const activeConv =
    conversations.find((c) => c.id === selectedConvId) ?? conversations[0] ?? null;

  useEffect(() => {
    if (activeConv && activeConv.id !== selectedConvId) {
      setSelectedConvId(activeConv.id);
    }
  }, [activeConv, selectedConvId]);

  const messagesQuery = useQuery({
    queryKey: ["real-messages", activeConv?.id],
    queryFn: () => listConversationMessages(activeConv!.id, 80),
    enabled: Boolean(activeConv?.id),
  });

  const messages = messagesQuery.data ?? [];

  const summaryMutation = useMutation({
    mutationFn: (mode: CatchUpMode) =>
      authorizedCatchUpSummary(activeConv!.id, mode, 3) as Promise<CatchUpSummaryResponse>,
  });

  const askMutation = useMutation({
    mutationFn: (question: string) =>
      authorizedCatchUpAsk(activeConv!.id, question) as Promise<CatchUpAskResponse>,
    onSuccess: (data) => {
      setQaHistory((prev) => [data, ...prev]);
      setQuestionInput("");
    },
  });

  useEffect(() => {
    if (activeConv?.id && activeTab !== "ask" && messages.length > 0) {
      summaryMutation.mutate(activeTab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv?.id, activeTab, messages.length]);

  function handleNavigateToSource(messageId: string) {
    if (!activeConv) return;
    navigate(`/chat?conv=${encodeURIComponent(activeConv.id)}&msg=${encodeURIComponent(messageId)}`);
  }

  function handleAskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConv || !questionInput.trim()) return;
    askMutation.mutate(questionInput.trim());
  }

  const messageMap = new Map<string, MessageRecord>(messages.map((m) => [m.id, m]));
  const summaryData = summaryMutation.data;

  return (
    <div className="catchup-page">
      <header className="catchup-hero">
        <div className="catchup-hero-top">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> CATCH-UP AI · SARVAM AI</div>
            <h1>Catch up on your conversations</h1>
            <p>
              AI summaries grounded strictly in your authorized database messages, with clickable
              source references.
            </p>
          </div>
          {activeConv && (
            <div className="catchup-stats">
              <div className="stat-chip">
                <strong>{activeConv.unread_count}</strong>
                <span>unread messages</span>
              </div>
              <div className="stat-chip">
                <strong>{messages.length}</strong>
                <span>messages loaded</span>
              </div>
            </div>
          )}
        </div>

        <div className="catchup-controls">
          <label className="catchup-select-wrap">
            <span>Conversation</span>
            <select
              value={activeConv?.id ?? ""}
              onChange={(e) => {
                setSelectedConvId(e.target.value);
                setQaHistory([]);
                summaryMutation.reset();
                askMutation.reset();
              }}
            >
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.unread_count} unread)
                </option>
              ))}
            </select>
          </label>

          <div className="catchup-tabs" role="tablist">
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

      {!activeConv || messages.length === 0 ? (
        <div className="panel catchup-empty">
          <MessageSquareText size={26} />
          <h3>No messages to analyze</h3>
          <p>Join a group conversation or send messages first to run Catch-Up AI.</p>
        </div>
      ) : activeTab === "ask" ? (
        <div className="panel catchup-panel">
          <div className="panel-heading">
            <div><h3>Ask AI about {activeConv.title}</h3></div>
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
              placeholder="Ask anything about this conversation..."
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
              <span>{askMutation.error instanceof Error ? askMutation.error.message : "Failed to ask AI."}</span>
            </div>
          )}

          <div className="qa-list">
            {qaHistory.map((item, idx) => (
              <article key={idx} className="qa-card">
                <div className="qa-question">Q: {item.question}</div>
                <p className="qa-answer">{item.answer}</p>
                <RealSourceRefs ids={item.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
              </article>
            ))}
          </div>
        </div>
      ) : summaryMutation.isPending ? (
        <div className="panel catchup-loading">
          <Loader2 size={24} className="spin" />
          <div>
            <strong>Analyzing {activeConv.title} with Sarvam AI...</strong>
            <span>Reading {messages.length} authorized messages.</span>
          </div>
        </div>
      ) : summaryMutation.isError ? (
        <div className="panel catchup-error-panel" role="alert">
          <AlertCircle size={22} />
          <div>
            <strong>Could not generate Catch-Up summary</strong>
            <p>{summaryMutation.error instanceof Error ? summaryMutation.error.message : "Sarvam AI request failed."}</p>
          </div>
          <button type="button" className="button button-dark" onClick={() => summaryMutation.mutate(activeTab)}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      ) : summaryData ? (
        <div className="catchup-results">
          {summaryData.is_fallback && (
            <div className="status-banner status-error" role="alert">
              <AlertCircle size={16} />
              <span>AI returned an unexpected format twice. You can retry or use Ask AI below.</span>
              <button type="button" className="button button-outline retry-btn" onClick={() => summaryMutation.mutate(activeTab)}>
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}

          <section className="panel catchup-overview-panel">
            <div className="panel-heading">
              <div><Sparkles size={16} className="accent-icon" /><h3>{summaryData.headline}</h3></div>
              <span className="grounding-pill">
                {summaryData.period_label ?? `${summaryData.analyzed_message_count} messages`} · {summaryData.model_used}
              </span>
            </div>
            <p className="catchup-summary-copy">{summaryData.summary}</p>
            {summaryData.suggested_followups && summaryData.suggested_followups.length > 0 && (
              <div className="suggested-questions" style={{ marginTop: 14, marginBottom: 0 }}>
                {summaryData.suggested_followups.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="question-chip"
                    onClick={() => {
                      setActiveTab("ask");
                      askMutation.mutate(q);
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </section>

          {summaryData.topics.length > 0 && (
            <section className="panel catchup-panel">
              <div className="panel-heading"><div><Clock size={16} className="accent-icon" /><h3>Important Conversations</h3></div></div>
              <div className="timeline-list">
                {summaryData.topics.map((t, i) => (
                  <div key={i} className="timeline-item">
                    <div className="timeline-head"><strong>{t.topic}</strong><span>{t.timeframe}</span></div>
                    <p>{t.summary}</p>
                    <RealSourceRefs ids={t.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="catchup-cards-grid">
            <RealGroundedCard title="Decisions Made" icon={<CheckCircle2 size={16} />} items={summaryData.decisions} messageMap={messageMap} onSelect={handleNavigateToSource} />
            <RealGroundedCard title="Pending Matters" icon={<ListChecks size={16} />} items={summaryData.pending_matters ?? [...summaryData.tasks_for_user, ...summaryData.questions_for_user]} messageMap={messageMap} onSelect={handleNavigateToSource} />
            <RealGroundedCard title="Important Dates & Events" icon={<Calendar size={16} />} items={summaryData.important_dates ?? summaryData.upcoming_events} messageMap={messageMap} onSelect={handleNavigateToSource} />
            <RealGroundedCard title="Family Updates" icon={<HelpCircle size={16} />} items={summaryData.family_updates ?? summaryData.announcements} messageMap={messageMap} onSelect={handleNavigateToSource} />
          </div>

          {summaryData.who_said_what && summaryData.who_said_what.length > 0 && (
            <section className="panel catchup-panel">
              <div className="panel-heading"><div><h3>Who Said What</h3></div></div>
              <div className="grounded-list">
                {summaryData.who_said_what.map((item, idx) => (
                  <div key={idx} className="grounded-item">
                    <p><strong>{item.speaker}:</strong> {item.statement}</p>
                    <RealSourceRefs ids={item.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}

function RealGroundedCard({
  title,
  icon,
  items,
  messageMap,
  onSelect,
}: {
  title: string;
  icon: React.ReactNode;
  items: GroundedItem[];
  messageMap: Map<string, MessageRecord>;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="panel catchup-panel">
      <div className="panel-heading"><div><span className="accent-icon">{icon}</span><h3>{title}</h3></div></div>
      {items.length === 0 ? (
        <p className="muted-copy">None found in these messages.</p>
      ) : (
        <div className="grounded-list">
          {items.map((item, idx) => (
            <div key={idx} className="grounded-item">
              <p>{item.text}</p>
              <RealSourceRefs ids={item.source_message_ids} messageMap={messageMap} onSelect={onSelect} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RealSourceRefs({
  ids,
  messageMap,
  onSelect,
}: {
  ids: string[];
  messageMap: Map<string, MessageRecord>;
  onSelect: (id: string) => void;
}) {
  if (!ids.length) return null;
  return (
    <div className="source-refs">
      {ids.map((id) => {
        const msg = messageMap.get(id);
        const sender = msg?.sender?.full_name ?? "Member";
        const snippet = msg?.content ? msg.content.slice(0, 42) + (msg.content.length > 42 ? "…" : "") : "Attachment";
        return (
          <button key={id} type="button" className="source-ref-chip" onClick={() => onSelect(id)}>
            <Megaphone size={11} />
            <span>{sender}: “{snippet}”</span>
            <ArrowUpRight size={11} />
          </button>
        );
      })}
    </div>
  );
}
