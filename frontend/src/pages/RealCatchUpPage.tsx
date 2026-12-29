import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Heart,
  HelpCircle,
  ListChecks,
  Loader2,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CompanionOrb } from "../components/CompanionOrb";
import { MessageListenButton } from "../components/MessageListenButton";
import { OccasionsPanel } from "../components/OccasionsPanel";
import { PollsPanel } from "../components/PollsPanel";
import { VoiceMicRecorder } from "../components/VoiceMicRecorder";
import { getCatchUpStrings } from "../lib/i18n";
import {
  authorizedCatchUpAsk,
  authorizedCatchUpSummary,
  getMyProfile,
  listConversationMessages,
  listFamilies,
  listMyConversations,
  SUPPORTED_LANGUAGES,
} from "../lib/api";
import type { CatchUpPeriod, MessageRecord } from "../lib/api";
import type {
  CatchUpAskResponse,
  CatchUpMode,
  CatchUpSummaryResponse,
} from "../services/catchupService";

type ActiveTab = CatchUpMode | "ask";

const PERIOD_OPTIONS: { id: CatchUpPeriod; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last_7_days", label: "Last 7 Days" },
  { id: "since_last_visit", label: "Since Last Visit" },
];

const SUGGESTED_QUESTIONS = [
  "What did I miss about Sunday dinner?",
  "Who is organizing the trip?",
  "What plans need my response?",
  "Summarize this in Telugu.",
];

function initials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

export function RealCatchUpPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialConv = searchParams.get("conv") ?? "";

  const conversationsQuery = useQuery({
    queryKey: ["real-conversations"],
    queryFn: listMyConversations,
  });

  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });

  const conversations = conversationsQuery.data ?? [];
  const [selectedConvId, setSelectedConvId] = useState(initialConv);
  const [activeTab, setActiveTab] = useState<ActiveTab>("quick");
  const [selectedPeriod, setSelectedPeriod] = useState<CatchUpPeriod>("since_last_visit");
  const [outputLanguageOverride, setOutputLanguageOverride] = useState<string | null>(null);
  const [questionInput, setQuestionInput] = useState("");
  const [qaHistory, setQaHistory] = useState<CatchUpAskResponse[]>([]);
  const [draftPoll, setDraftPoll] = useState<{
    question: string;
    options: string[];
    occasionKey?: string | null;
  } | null>(null);

  const activeConv =
    conversations.find((c) => c.id === selectedConvId) ?? conversations[0] ?? null;

  const activeFamilyId =
    activeConv?.family_id ?? familiesQuery.data?.[0]?.id ?? null;
  const activeFamilyName =
    familiesQuery.data?.find((f) => f.id === activeFamilyId)?.name ?? activeConv?.title ?? "Your Family";
  const preferredLanguage = profileQuery.data?.preferred_language ?? "en-IN";
  const outputLanguage = outputLanguageOverride ?? preferredLanguage;
  const cuStr = getCatchUpStrings(outputLanguage);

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
    mutationFn: ({ mode, period, lang }: { mode: CatchUpMode; period: CatchUpPeriod; lang: string }) =>
      authorizedCatchUpSummary(
        activeConv!.id,
        mode,
        period === "last_7_days" ? 7 : period === "yesterday" ? 1 : 3,
        period,
        undefined,
        lang,
      ) as Promise<CatchUpSummaryResponse>,
  });

  const askMutation = useMutation({
    mutationFn: (question: string) =>
      authorizedCatchUpAsk(activeConv!.id, question, outputLanguage) as Promise<CatchUpAskResponse>,
    onSuccess: (data) => {
      setQaHistory((prev) => [data, ...prev]);
      setQuestionInput("");
    },
  });

  function triggerSummary(mode: CatchUpMode, period: CatchUpPeriod) {
    if (!activeConv) return;
    setActiveTab(mode);
    setSelectedPeriod(period);
    summaryMutation.mutate({ mode, period, lang: outputLanguage });
  }

  useEffect(() => {
    if (activeConv?.id && activeTab !== "ask" && messages.length > 0) {
      summaryMutation.mutate({ mode: activeTab, period: selectedPeriod, lang: outputLanguage });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv?.id, activeTab, selectedPeriod, outputLanguage, messages.length]);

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
  const zeroUnread = Boolean(activeConv && activeConv.unread_count === 0);

  // Derived structured fallbacks so even older cached payloads render beautifully
  const keyHighlights = summaryData?.key_highlights?.length
    ? summaryData.key_highlights
    : (summaryData?.topics ?? []).map((t) => ({
        title: t.topic,
        summary: t.summary,
        participants: [] as string[],
        date_or_time: t.timeframe,
        source_message_ids: t.source_message_ids,
      }));

  const structuredDecisions = summaryData?.structured_decisions?.length
    ? summaryData.structured_decisions
    : (summaryData?.decisions ?? []).map((d) => ({
        text: d.text,
        status: "confirmed" as const,
        source_message_ids: d.source_message_ids,
      }));

  const actionItems = summaryData?.action_items?.length
    ? summaryData.action_items
    : (summaryData?.tasks_for_user ?? []).map((t) => ({
        task: t.text,
        assigned_to: null,
        due_date: null,
        source_message_ids: t.source_message_ids,
      }));

  const upcomingPlans = summaryData?.upcoming_plans?.length
    ? summaryData.upcoming_plans
    : (summaryData?.important_dates ?? summaryData?.upcoming_events ?? []).map((e) => ({
        title: e.text,
        date_or_time: null,
        location: null,
        source_message_ids: e.source_message_ids,
      }));

  const attentionQuestions =
    summaryData?.questions_for_user && summaryData.questions_for_user.length > 0
      ? summaryData.questions_for_user
      : summaryData?.pending_matters ?? [];

  const familyMoments = summaryData?.family_moments ?? [];

  return (
    <div className="catchup-page mf-cu-theme">
      <header className="mf-cu-hero">
        <div className="mf-cu-glow mf-cu-glow-blue" aria-hidden="true" />
        <div className="mf-cu-glow mf-cu-glow-amber" aria-hidden="true" />

        <div className="catchup-hero-top mf-cu-hero-inner">
          <div>
            <div className="mf-cu-kicker">
              <Sparkles size={13} aria-hidden="true" /> FAMILY CATCH-UP AI
            </div>
            <h1>{activeFamilyName} Catch-Up</h1>
            <p>
              Clear, structured highlights grounded in your real messages—with clickable links to
              every source.
            </p>
          </div>
          {activeConv && (
            <div className="mf-cu-metrics">
              <div className="mf-cu-metric">
                <strong>{summaryData?.analyzed_message_count ?? messages.length}</strong>
                <span>analyzed</span>
              </div>
              <div className="mf-cu-metric amber">
                <strong>{activeConv.unread_count}</strong>
                <span>unread</span>
              </div>
            </div>
          )}
        </div>

        <div className="catchup-controls mf-cu-hero-inner">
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
              {conversations.length === 0 ? (
                <option value="">No conversations yet</option>
              ) : (
                conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.unread_count} unread)
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="catchup-select-wrap">
            <span>Language</span>
            <select
              aria-label="Summary language"
              value={outputLanguage}
              onChange={(e) => setOutputLanguageOverride(e.target.value)}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>

          <div className="catchup-tabs" role="tablist" aria-label="Catch-Up mode">
            {(
              [
                { id: "quick", label: "Quick" },
                { id: "detailed", label: "Detailed" },
                { id: "important", label: "Important" },
                { id: "ask", label: "Ask AI" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`mf-cu-tab ${activeTab === tab.id ? "is-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activeConv && activeTab !== "ask" && (
          <div className="mf-period-strip mf-cu-hero-inner" role="group" aria-label="Catch-Up time period">
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`mf-cu-period ${selectedPeriod === p.id ? "is-active" : ""}`}
                onClick={() => setSelectedPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Friendly Zero-Unread Companion */}
      {activeConv && zeroUnread && messages.length > 0 && (
        <section className="panel mf-cu-caught-up" aria-label="All caught up companion">
          <div className="mf-caught-up-row">
            <CompanionOrb state="idle" size="md" label="MyFamily Catch-Up Companion" />
            <div className="mf-caught-up-copy">
              <strong>{cuStr.allCaughtUpTitle}</strong>
              <p>
                Nothing unread in {activeConv.title}. Revisit Today, Yesterday, or Last 7 Days
                anytime.
              </p>
            </div>
          </div>
          <div className="mf-caught-up-actions">
            <button type="button" className="mf-cu-action-chip primary" onClick={() => triggerSummary("quick", "today")}>
              Today&apos;s recap
            </button>
            <button type="button" className="mf-cu-action-chip" onClick={() => triggerSummary("detailed", "last_7_days")}>
              Weekly highlights
            </button>
            <button type="button" className="mf-cu-action-chip" onClick={() => triggerSummary("important", "last_7_days")}>
              Upcoming plans
            </button>
            <button
              type="button"
              className="mf-cu-action-chip"
              onClick={() => {
                setActiveTab("ask");
                askMutation.mutate("What plans need my response?");
              }}
            >
              Ask AI
            </button>
          </div>
        </section>
      )}

      {!activeConv || messages.length === 0 ? (
        <div className="panel catchup-empty">
          <CompanionOrb state="idle" size="md" label="MyFamily Companion" />
          <h3>{cuStr.noHistoryTitle}</h3>
          <p>
            Start a family conversation and I&apos;ll organize highlights, confirmed decisions,
            plans, and action items for you.
          </p>
          <Link to="/chat" className="button button-dark" style={{ marginTop: 8 }}>
            <MessageSquareText size={15} /> Start a family conversation
          </Link>
        </div>
      ) : activeTab !== "ask" && summaryMutation.isPending ? (
        <div className="panel catchup-loading mf-cu-loading">
          <Loader2 size={24} className="spin" />
          <div>
            <strong>Organizing {activeConv.title} highlights…</strong>
            <span>Analyzing real messages for {PERIOD_OPTIONS.find((p) => p.id === selectedPeriod)?.label}.</span>
          </div>
        </div>
      ) : activeTab !== "ask" && summaryMutation.isError ? (
        <div className="panel catchup-error-panel" role="alert">
          <AlertCircle size={22} />
          <div>
            <strong>Could not generate Catch-Up summary</strong>
            <p>{summaryMutation.error instanceof Error ? summaryMutation.error.message : "Sarvam AI request failed."}</p>
          </div>
          <button
            type="button"
            className="button button-dark"
            onClick={() => summaryMutation.mutate({ mode: activeTab, period: selectedPeriod, lang: outputLanguage })}
          >
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      ) : activeTab !== "ask" && summaryData ? (
        <div className="mf-cu-sections">
          {summaryData.is_fallback && (
            <div className="status-banner status-error" role="alert">
              <AlertCircle size={16} />
              <span>AI returned an unexpected format twice. Retry or ask a specific question below.</span>
              <button
                type="button"
                className="button button-outline retry-btn"
                onClick={() => summaryMutation.mutate({ mode: activeTab, period: selectedPeriod, lang: outputLanguage })}
              >
                <RefreshCw size={13} /> Retry
              </button>
            </div>
          )}

          {/* Quick Overview */}
          <section className="panel mf-cu-overview">
            <div className="mf-cu-overview-head">
              <div>
                <span className="mf-cu-eyebrow">{cuStr.quickOverview}</span>
                <h2>{summaryData.headline}</h2>
              </div>
              <div className="mf-cu-badges">
                <span className="mf-count-badge unread">{summaryData.unread_message_count ?? 0} unread</span>
                <span className="mf-count-badge read">
                  {summaryData.read_message_count ?? summaryData.analyzed_message_count} read
                </span>
                <span className="mf-cu-period-badge">
                  {summaryData.period_label ?? PERIOD_OPTIONS.find((p) => p.id === selectedPeriod)?.label}
                </span>
                {summaryData.cached && <span className="mf-cu-period-badge">Instant cache</span>}
              </div>
            </div>
            <p className="mf-cu-overview-text">{summaryData.summary}</p>
            <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 8 }}>
              <MessageListenButton
                messageId={`cu-full-${activeConv.id}-${selectedPeriod}-${outputLanguage}`}
                text={`${summaryData.headline}. ${summaryData.summary}${
                  keyHighlights.length > 0
                    ? " " + keyHighlights.map((h) => `${h.title}: ${h.summary}`).join(". ")
                    : ""
                }${
                  structuredDecisions.length > 0
                    ? " " + structuredDecisions.map((d) => d.text).join(". ")
                    : ""
                }${
                  actionItems.length > 0
                    ? " " + actionItems.map((a) => a.task).join(". ")
                    : ""
                }${
                  upcomingPlans.length > 0
                    ? " " + upcomingPlans.map((p) => p.title).join(". ")
                    : ""
                }`}
                languageCode={outputLanguage}
                useArbitraryText
                label={cuStr.listenToCatchUp}
                large
              />
            </div>
          </section>

          {/* Key Highlights */}
          {keyHighlights.length > 0 && (
            <CollapsibleSection
              title={`${cuStr.keyHighlights} (${keyHighlights.length})`}
              icon={<Sparkles size={16} />}
              defaultOpen
            >
              <div style={{ marginBottom: 10 }}>
                <MessageListenButton
                  messageId={`cu-hl-${activeConv.id}-${outputLanguage}`}
                  text={keyHighlights.map((h) => `${h.title}: ${h.summary}`).join(". ")}
                  languageCode={outputLanguage}
                  useArbitraryText
                  label={cuStr.listenToSection}
                />
              </div>
              <div className="mf-cu-highlight-grid">
                {keyHighlights.map((hl, idx) => (
                  <article key={idx} className="mf-cu-highlight-card">
                    <div className="mf-cu-highlight-top">
                      <strong>{hl.title}</strong>
                      {hl.date_or_time && (
                        <span className="mf-cu-meta-pill">
                          <Clock size={11} aria-hidden="true" /> {hl.date_or_time}
                        </span>
                      )}
                    </div>
                    <p>{hl.summary}</p>
                    {hl.participants.length > 0 && (
                      <div className="mf-cu-avatars" aria-label="Participants">
                        {hl.participants.slice(0, 5).map((name) => (
                          <span key={name} className="mf-cu-avatar-chip" title={name}>
                            <span className="mf-cu-avatar-dot" aria-hidden="true">{initials(name)}</span>
                            <span>{name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <RealSourceRefs ids={hl.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                  </article>
                ))}
              </div>
            </CollapsibleSection>
          )}

          <div className="mf-cu-two-col">
            {/* Decisions Made */}
            <CollapsibleSection
              title={`${cuStr.decisionsMade} (${structuredDecisions.length})`}
              icon={<CheckCircle2 size={16} />}
              defaultOpen
            >
              {structuredDecisions.length === 0 ? (
                <p className="muted-copy">No confirmed decisions or suggestions found in this period.</p>
              ) : (
                <div className="mf-cu-list">
                  <div style={{ marginBottom: 8 }}>
                    <MessageListenButton
                      messageId={`cu-dec-${activeConv.id}-${outputLanguage}`}
                      text={structuredDecisions.map((d) => d.text).join(". ")}
                      languageCode={outputLanguage}
                      useArbitraryText
                      label={cuStr.listenToSection}
                    />
                  </div>
                  {structuredDecisions.map((d, idx) => (
                    <div key={idx} className="mf-cu-item">
                      <span className={`mf-cu-status-pill ${d.status === "confirmed" ? "is-confirmed" : "is-suggestion"}`}>
                        {d.status === "confirmed" ? cuStr.confirmed : cuStr.suggestion}
                      </span>
                      <p>{d.text}</p>
                      <RealSourceRefs ids={d.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>

            {/* Action Items */}
            <CollapsibleSection
              title={`${cuStr.actionItems} (${actionItems.length})`}
              icon={<ListChecks size={16} />}
              defaultOpen
            >
              {actionItems.length === 0 ? (
                <p className="muted-copy">No explicit action items found.</p>
              ) : (
                <div className="mf-cu-list">
                  <div style={{ marginBottom: 8 }}>
                    <MessageListenButton
                      messageId={`cu-act-${activeConv.id}-${outputLanguage}`}
                      text={actionItems.map((item) => item.task).join(". ")}
                      languageCode={outputLanguage}
                      useArbitraryText
                      label={cuStr.listenToSection}
                    />
                  </div>
                  {actionItems.map((item, idx) => (
                    <div key={idx} className="mf-cu-item">
                      <p><strong>{item.task}</strong></p>
                      {(item.assigned_to || item.due_date) && (
                        <div className="mf-cu-item-meta">
                          {item.assigned_to && (
                            <span className="mf-cu-meta-pill">
                              <UserCheck size={11} aria-hidden="true" /> {item.assigned_to}
                            </span>
                          )}
                          {item.due_date && (
                            <span className="mf-cu-meta-pill amber">
                              <Calendar size={11} aria-hidden="true" /> Due {item.due_date}
                            </span>
                          )}
                        </div>
                      )}
                      <RealSourceRefs ids={item.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>
          </div>

          <div className="mf-cu-two-col">
            {/* Upcoming Plans */}
            <CollapsibleSection
              title={`${cuStr.upcomingPlans} (${upcomingPlans.length})`}
              icon={<Calendar size={16} />}
              defaultOpen
            >
              {upcomingPlans.length === 0 ? (
                <p className="muted-copy">No upcoming events mentioned in these messages.</p>
              ) : (
                <div className="mf-cu-list">
                  <div style={{ marginBottom: 8 }}>
                    <MessageListenButton
                      messageId={`cu-plans-${activeConv.id}-${outputLanguage}`}
                      text={upcomingPlans.map((p) => `${p.title}${p.date_or_time ? `, ${p.date_or_time}` : ""}`).join(". ")}
                      languageCode={outputLanguage}
                      useArbitraryText
                      label={cuStr.listenToSection}
                    />
                  </div>
                  {upcomingPlans.map((plan, idx) => (
                    <div key={idx} className="mf-cu-item">
                      <p><strong>{plan.title}</strong></p>
                      {(plan.date_or_time || plan.location) && (
                        <div className="mf-cu-item-meta">
                          {plan.date_or_time && (
                            <span className="mf-cu-meta-pill">
                              <Clock size={11} aria-hidden="true" /> {plan.date_or_time}
                            </span>
                          )}
                          {plan.location && (
                            <span className="mf-cu-meta-pill amber">
                              <MapPin size={11} aria-hidden="true" /> {plan.location}
                            </span>
                          )}
                        </div>
                      )}
                      <RealSourceRefs ids={plan.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>

            {/* Questions Requiring Your Attention */}
            <CollapsibleSection
              title={`${cuStr.needsAttention} (${attentionQuestions.length})`}
              icon={<HelpCircle size={16} />}
              defaultOpen
            >
              {attentionQuestions.length === 0 ? (
                <p className="muted-copy">No open questions waiting on you right now.</p>
              ) : (
                <div className="mf-cu-list">
                  <div style={{ marginBottom: 8 }}>
                    <MessageListenButton
                      messageId={`cu-q-${activeConv.id}-${outputLanguage}`}
                      text={attentionQuestions.map((q) => q.text).join(". ")}
                      languageCode={outputLanguage}
                      useArbitraryText
                      label={cuStr.listenToSection}
                    />
                  </div>
                  {attentionQuestions.map((q, idx) => (
                    <div key={idx} className="mf-cu-item">
                      <p>{q.text}</p>
                      <div className="mf-cu-item-meta">
                        <RealSourceRefs ids={q.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                        <Link
                          to={`/chat?conv=${encodeURIComponent(activeConv.id)}`}
                          className="mf-cu-open-chat"
                        >
                          <MessageCircle size={12} aria-hidden="true" /> Open conversation
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>
          </div>

          {/* Optional Family Moments (only when backed by actual messages) */}
          {familyMoments.length > 0 && (
            <CollapsibleSection
              title={`${cuStr.familyMoments} (${familyMoments.length})`}
              icon={<Heart size={16} />}
              defaultOpen
            >
              <div className="mf-cu-list">
                <div style={{ marginBottom: 8 }}>
                  <MessageListenButton
                    messageId={`cu-mom-${activeConv.id}-${outputLanguage}`}
                    text={familyMoments.map((m) => m.text).join(". ")}
                    languageCode={outputLanguage}
                    useArbitraryText
                    label={cuStr.listenToSection}
                  />
                </div>
                {familyMoments.map((m, idx) => (
                  <div key={idx} className="mf-cu-moment-card">
                    <p>{m.text}</p>
                    <RealSourceRefs ids={m.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                  </div>
                ))}
              </div>
            </CollapsibleSection>
          )}
        </div>
      ) : null}

      {/* Inline Ask MyFamily AI */}
      {activeConv && messages.length > 0 && (
        <section className="panel mf-cu-ask-panel" aria-label="Ask MyFamily AI">
          <div className="panel-heading">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Sparkles size={16} className="mf-cu-accent-blue" aria-hidden="true" />
              <h3>{cuStr.askHeading} · {activeConv.title}</h3>
            </div>
            <span className="grounding-pill">Grounded in {messages.length} messages</span>
          </div>

          <p className="muted-copy" style={{ fontSize: 12.5, marginTop: 6 }}>{cuStr.speakQuestionHint}</p>

          <div className="suggested-questions" style={{ marginTop: 10 }}>
            {[...SUGGESTED_QUESTIONS, ...(summaryData?.suggested_followups ?? []).slice(0, 2)].map((q) => (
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
              placeholder={cuStr.askPlaceholder}
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              disabled={askMutation.isPending}
            />
            <VoiceMicRecorder
              disabled={askMutation.isPending}
              preferredLanguage={outputLanguage}
              large
              onTranscribed={(text) => setQuestionInput((prev) => (prev ? `${prev} ${text}` : text))}
            />
            <button
              type="submit"
              className="button button-dark"
              disabled={askMutation.isPending || !questionInput.trim()}
            >
              {askMutation.isPending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
              {askMutation.isPending ? "Asking..." : cuStr.askButton}
            </button>
          </form>

          {askMutation.isError && (
            <div className="status-banner status-error" role="alert" style={{ marginTop: 8 }}>
              <AlertCircle size={16} />
              <span>{askMutation.error instanceof Error ? askMutation.error.message : "Failed to ask AI."}</span>
            </div>
          )}

          {qaHistory.length > 0 && (
            <div className="qa-list" style={{ marginTop: 12 }}>
              {qaHistory.map((item, idx) => (
                <article key={idx} className="qa-card">
                  <div className="qa-question">Q: {item.question}</div>
                  <p className="qa-answer">{item.answer}</p>
                  <div style={{ margin: "6px 0" }}>
                    <MessageListenButton
                      messageId={`cu-qa-${activeConv.id}-${idx}-${outputLanguage}`}
                      text={item.answer}
                      languageCode={outputLanguage}
                      useArbitraryText
                      label={cuStr.listenToSection}
                    />
                  </div>
                  <RealSourceRefs ids={item.source_message_ids} messageMap={messageMap} onSelect={handleNavigateToSource} />
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Festivals, Special Occasions & Real Interactive Polls */}
      {activeFamilyId && (
        <div className="mf-festivals-polls-grid">
          <OccasionsPanel
            familyId={activeFamilyId}
            language={outputLanguage}
            onCreatePollFromOccasion={(poll) => setDraftPoll(poll)}
          />
          <PollsPanel
            familyId={activeFamilyId}
            familyName={activeFamilyName}
            draftPoll={draftPoll}
            onClearDraft={() => setDraftPoll(null)}
          />
        </div>
      )}
    </div>
  );
}

function CollapsibleSection({
  title,
  icon,
  defaultOpen = true,
  children,
}: {
  title: string;
  icon: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="panel mf-cu-section">
      <button
        type="button"
        className="mf-cu-section-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="mf-cu-section-title">
          <span className="mf-cu-section-icon" aria-hidden="true">{icon}</span>
          <strong>{title}</strong>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && <div className="mf-cu-section-body">{children}</div>}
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
