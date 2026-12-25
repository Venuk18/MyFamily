import { useState } from "react";
import type { FormEvent } from "react";
import { Heart, KeyRound, Loader2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function ResetPasswordPage() {
  const { updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await updatePassword(password);
      setSuccess("Password updated! Redirecting to your family space...");
      setTimeout(() => navigate("/", { replace: true }), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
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

        <h1 className="auth-title">Choose a new password</h1>
        <p className="auth-subtitle">Enter a strong password for your My Family account.</p>

        {error && <div className="status-banner status-error" role="alert">{error}</div>}
        {success && <div className="status-banner status-success" role="status">{success}</div>}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>New password</span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span>Confirm new password</span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={submitting}
            />
          </label>

          <button className="button button-dark auth-submit" type="submit" disabled={submitting}>
            {submitting ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
            {submitting ? "Updating..." : "Update password"}
          </button>
        </form>

        <div className="auth-footer">
          <Link className="text-link" to="/login">Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
