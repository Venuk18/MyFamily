import { useState } from "react";
import type { FormEvent } from "react";
import { Heart, Loader2, UserPlus } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { checkUsernameAvailable } from "../lib/api";

const USERNAME_REGEX = /^[a-z0-9_]{3,30}$/;

export function RegisterPage() {
  const { signUp, isConfigured, configError } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";

  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const normalizedUsername = username.trim().toLowerCase();
    if (!USERNAME_REGEX.test(normalizedUsername)) {
      setError("Username must be 3-30 characters (lowercase letters, numbers, or underscores).");
      return;
    }
    if (fullName.trim().length < 2) {
      setError("Please enter your display name.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const check = await checkUsernameAvailable(normalizedUsername);
      if (!check.available) {
        setError("That username is already taken. Please choose another.");
        setSubmitting(false);
        return;
      }

      await signUp(password, fullName, normalizedUsername);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create account.");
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

        <h1 className="auth-title">Create your account</h1>
        <p className="auth-subtitle">Start a private space for the people who matter most.</p>

        {!isConfigured && (
          <div className="status-banner status-error" role="alert">
            {configError ?? "Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured yet."}
          </div>
        )}

        {error && (
          <div className="status-banner status-error" role="alert">
            {error}
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Username</span>
            <input
              type="text"
              required
              autoComplete="username"
              placeholder="e.g. arjun_sharma"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span>Display name</span>
            <input
              type="text"
              required
              autoComplete="name"
              placeholder="e.g. Arjun Sharma"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </label>

          <button className="button button-dark auth-submit" type="submit" disabled={submitting || !isConfigured}>
            {submitting ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>

        <div className="auth-footer">
          Already have an account?{" "}
          <Link
            className="text-link"
            to={redirectTo !== "/" ? `/login?redirect=${encodeURIComponent(redirectTo)}` : "/login"}
          >
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
