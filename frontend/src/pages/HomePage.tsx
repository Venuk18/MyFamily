import { ArrowRight, CheckCircle2, Heart, Lock, MessageCircle, Sparkles, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";
import { CircleArtwork } from "../components/CircleArtwork";

export function HomePage() {
  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="brand">
          <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">private family &amp; friends space</div>
          </div>
        </div>
        <div className="landing-nav-actions">
          <Link to="/demo" className="button button-outline">Explore Demo</Link>
          <Link to="/login" className="button button-outline">Sign in</Link>
          <Link to="/register" className="button button-dark">Get started</Link>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="eyebrow"><span className="eyebrow-line" /> PRIVATE BY DESIGN · POWERED BY SARVAM AI</div>
          <h1>Where family and close friends stay truly close.</h1>
          <p>
            MyFamily brings your family circles and friend groups into one calm, private messaging
            platform — with real-time group &amp; direct chats, unread tracking, and Catch-Up AI
            so you never miss what matters.
          </p>
          <div className="form-actions">
            <Link to="/register" className="button button-dark landing-cta">
              Create your account <ArrowRight size={16} />
            </Link>
            <Link to="/login" className="button button-outline landing-cta">
              Sign in
            </Link>
            <Link to="/demo" className="button button-outline landing-cta">
              <Sparkles size={15} /> Explore Demo Family
            </Link>
          </div>
          <CircleArtwork />
        </section>

        <section className="landing-features">
          <article className="panel landing-feature-card">
            <div className="future-icon"><UsersRound size={22} /></div>
            <h3>Family &amp; Friends Groups</h3>
            <p>
              Organize separate spaces for your family, cousins, and college friends with role-based
              permissions and private direct messages.
            </p>
          </article>

          <article className="panel landing-feature-card">
            <div className="future-icon"><MessageCircle size={22} /></div>
            <h3>Real-Time Messaging &amp; Read Receipts</h3>
            <p>
              Instant message delivery, accurate per-user unread counts across devices, message
              search, and media attachments.
            </p>
          </article>

          <article className="panel landing-feature-card">
            <div className="future-icon"><Sparkles size={22} /></div>
            <h3>Catch-Up AI with Source Links</h3>
            <p>
              Away for a few days? Get grounded summaries of decisions, tasks, and plan changes with
              clickable links to the original messages.
            </p>
          </article>
        </section>

        <section className="panel landing-security-strip">
          <div>
            <strong>Built for privacy</strong>
            <span>Row Level Security ensures only group members and DM participants can read their messages.</span>
          </div>
          <div className="landing-security-badges">
            <span><Lock size={14} /> Supabase Auth &amp; RLS</span>
            <span><CheckCircle2 size={14} /> Real-Time Sync</span>
          </div>
        </section>
      </main>
    </div>
  );
}
