import { useState } from "react";
import type { FormEvent } from "react";
import { Heart, Loader2, Mail } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function ForgotPasswordPage() {
  const { requestPasswordReset, isConfigured, configError } = useAuth();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(email);
      setSuccess("If an account exists for that email, a password reset link has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send password reset email.");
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

        <h1 className="auth-title">Reset your password</h1>
        <p className="auth-subtitle">Enter your email address and we&apos;ll send you a reset link.</p>

        {!isConfigured && (
          <div className="status-banner status-error" role="alert">
            {configError ?? "Supabase environment variables are not configured yet."}
          </div>
        )}
        {error && <div className="status-banner status-error" role="alert">{error}</div>}
        {success && <div className="status-banner status-success" role="status">{success}</div>}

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

          <button className="button button-dark auth-submit" type="submit" disabled={submitting || !isConfigured}>
            {submitting ? <Loader2 size={16} className="spin" /> : <Mail size={16} />}
            {submitting ? "Sending link..." : "Send reset link"}
          </button>
        </form>

        <div className="auth-footer">
          Remembered it? <Link className="text-link" to="/login">Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
