import { useState } from "react";
import type { FormEvent } from "react";
import { Heart, Loader2, LogIn } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function LoginPage() {
  const { signIn, isConfigured } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">a little closer, every day</div>
          </div>
        </div>

        <h1 className="auth-title">Welcome back</h1>
        <p className="auth-subtitle">Sign in to step into your private family space.</p>

        {!isConfigured && (
          <div className="status-banner status-error" role="alert">
            Supabase environment variables (<code>VITE_SUPABASE_URL</code> and{" "}
            <code>VITE_SUPABASE_ANON_KEY</code>) are not configured yet.
          </div>
        )}

        {error && (
          <div className="status-banner status-error" role="alert">
            {error}
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Email address</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </label>

          <button className="button button-dark auth-submit" type="submit" disabled={submitting || !isConfigured}>
            {submitting ? <Loader2 size={16} className="spin" /> : <LogIn size={16} />}
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="auth-links-row">
          <Link className="text-link" to="/forgot-password">
            Forgot password?
          </Link>
          <Link className="text-link" to="/demo">
            Explore Demo Family →
          </Link>
        </div>

        <div className="auth-footer">
          New to My Family?{" "}
          <Link
            className="text-link"
            to={redirectTo !== "/" ? `/register?redirect=${encodeURIComponent(redirectTo)}` : "/register"}
          >
            Create an account
          </Link>
        </div>
      </div>
    </div>
  );
}
