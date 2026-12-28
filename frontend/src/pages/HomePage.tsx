import { useRef, useState } from "react";
import type { RefObject } from "react";
import { ArrowRight, CalendarDays, Check, Heart, Languages, MessageCircle, RotateCcw, Sparkles, UserRound, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";
import "./home-page.css";

const features = [
  { id: "chat", icon: MessageCircle, title: "Private chats", description: "Keep family conversations and direct messages in one place." },
  { id: "ai", icon: Sparkles, title: "AI companion", description: "Catch up on missed plans and get ideas for time together." },
  { id: "activity", icon: CalendarDays, title: "Shared activities", description: "Plan gatherings and games, and invite family to join." },
  { id: "language", icon: Languages, title: "Voice and language", description: "Speak a message or translate supported languages in chat." },
] as const;
type PreviewMode = typeof features[number]["id"];

function FamilyOrbit() {
  return (
    <div className="family-orbit" aria-hidden="true">
      <div className="orbit-plane orbit-plane-one" />
      <div className="orbit-plane orbit-plane-two" />
      <div className="orbit-center"><Heart size={30} fill="currentColor" /></div>
      <div className="orbit-person orbit-person-one"><UserRound size={24} /></div>
      <div className="orbit-person orbit-person-two"><UsersRound size={22} /></div>
      <div className="orbit-person orbit-person-three"><UserRound size={19} /></div>
      <span className="orbit-star orbit-star-one" />
      <span className="orbit-star orbit-star-two" />
    </div>
  );
}

const translations = {
  English: "Shall we have lunch together on Sunday?",
  Telugu: "ఆదివారం మనం కలిసి భోజనం చేద్దామా?",
  Hindi: "क्या हम रविवार को साथ में दोपहर का खाना खाएँ?",
  Tamil: "ஞாயிற்றுக்கிழமை நாம் ஒன்றாக மதிய உணவு சாப்பிடலாமா?",
};

function InteractivePreview({ mode, setMode, previewRef }: {
  mode: PreviewMode;
  setMode: (mode: PreviewMode) => void;
  previewRef: RefObject<HTMLDivElement | null>;
}) {
  const [reply, setReply] = useState("");
  const [showIdea, setShowIdea] = useState(false);
  const [joined, setJoined] = useState(false);
  const [language, setLanguage] = useState<keyof typeof translations>("English");
  function reset() {
    setMode("chat");
    setReply("");
    setShowIdea(false);
    setJoined(false);
    setLanguage("English");
  }
  return (
    <div className="home-preview" ref={previewRef} tabIndex={-1} aria-label="Interactive product preview"
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        event.currentTarget.style.setProperty("--tilt-x", `${-y * 5}deg`);
        event.currentTarget.style.setProperty("--tilt-y", `${x * 5}deg`);
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty("--tilt-x");
        event.currentTarget.style.removeProperty("--tilt-y");
      }}>
      <div className="home-preview-heading">
        <span className="home-preview-icon"><Sparkles size={19} /></span>
        <div><strong>Try MyFamily</strong><small>Interactive example</small></div>
        <button className="home-reset" type="button" onClick={reset} aria-label="Reset example"><RotateCcw size={16} /></button>
      </div>
      <div className="home-preview-tabs" aria-label="Choose an example">
        {features.map(({ id, icon: Icon, title }) => (
          <button key={id} type="button" aria-label={title} aria-pressed={mode === id} onClick={() => setMode(id)}>
            <Icon size={16} /><span>{title === "Voice and language" ? "Language" : title === "Shared activities" ? "Activities" : title === "AI companion" ? "AI" : "Chat"}</span>
          </button>
        ))}
      </div>
      <div className="home-preview-content" aria-live="polite">
        {mode === "chat" && <>
          <div className="home-bubble"><strong>Grandma</strong><span>{translations.English}</span></div>
          {reply ? <div className="home-bubble home-bubble-reply"><strong>You</strong><span>{reply}</span></div> :
            <div className="home-preview-options">
              {["Yes, I’ll be there!", "Let’s pick a time."].map((text) => <button type="button" key={text} onClick={() => setReply(text)}>{text}</button>)}
            </div>}
        </>}
        {mode === "ai" && <>
          <div className="home-bubble"><strong>Companion</strong><span>Want an idea for family time?</span></div>
          {showIdea ? <div className="home-bubble home-bubble-reply"><strong>Companion</strong><span>Try a 10-minute memory round. Everyone shares a childhood story.</span></div> :
            <button className="home-preview-action" type="button" onClick={() => setShowIdea(true)}>Suggest an activity <ArrowRight size={15} /></button>}
        </>}
        {mode === "activity" && <>
          <div className="home-bubble"><strong>Family lunch</strong><span>Sunday · 12:30 PM · At home</span></div>
          <button className="home-preview-action" type="button" onClick={() => setJoined(!joined)}>
            {joined ? <><Check size={15} /> Joined · Undo</> : <>Join activity <ArrowRight size={15} /></>}
          </button>
        </>}
        {mode === "language" && <>
          <label className="home-language-select">Translate example
            <select value={language} onChange={(e) => setLanguage(e.target.value as keyof typeof translations)}>
              {Object.keys(translations).map((lang) => <option key={lang}>{lang}</option>)}
            </select>
          </label>
          <div className="home-bubble"><strong>Grandma</strong><span>{translations[language]}</span></div>
        </>}
      </div>
      <div className="home-preview-note"><Sparkles size={15} /> Sample only · No messages are sent</div>
    </div>
  );
}

export function HomePage() {
  const [mode, setMode] = useState<PreviewMode>("chat");
  const previewRef = useRef<HTMLDivElement>(null);
  function explore(next: PreviewMode) {
    setMode(next);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    previewRef.current?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "center" });
    previewRef.current?.focus({ preventScroll: true });
  }
  return (
    <div className="landing-shell home-page">
      <header className="landing-nav home-nav">
        <div className="brand">
          <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">Family &amp; friends</div>
          </div>
        </div>
        <nav className="landing-nav-actions" aria-label="Account">
          <Link to="/login" className="button button-outline">Sign in</Link>
          <Link to="/register" className="button button-dark">Create account</Link>
        </nav>
      </header>

      <main className="landing-main">
        <section className="landing-hero home-hero">
          <div className="home-hero-copy">
            <div className="home-label"><Heart size={15} /> Your private family space</div>
            <h1>Where family and close friends stay truly close.</h1>
            <p>Chat with family, catch up on plans, and find things to do together with your AI companion.</p>
            <div className="home-actions">
              <Link to="/register" className="button button-dark">Create account <ArrowRight size={18} /></Link>
              <Link to="/login" className="button button-outline">Sign in</Link>
            </div>
            <FamilyOrbit />
          </div>
          <InteractivePreview mode={mode} setMode={setMode} previewRef={previewRef} />
        </section>

        <section className="home-features-section" aria-labelledby="home-features-title">
          <div className="home-section-heading">
            <h2 id="home-features-title">What you can do</h2>
            <p>Simple ways to stay in touch.</p>
          </div>
          <div className="landing-features">
            {features.map(({ id, icon: Icon, title, description }) => (
              <article className="panel landing-feature-card" key={title}>
                <div className="future-icon"><Icon size={22} /></div>
                <h3>{title}</h3>
                <p>{description}</p>
                <button type="button" className="home-explore" aria-label={`Try ${title} example`} onClick={() => explore(id)}>Try example <ArrowRight size={15} /></button>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
