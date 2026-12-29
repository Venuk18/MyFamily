import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, Check, Globe, Heart, Loader2, UserPlus } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { checkUsernameAvailable, SUPPORTED_LANGUAGES } from "../lib/api";

const USERNAME_REGEX = /^[a-z0-9_]{3,30}$/;

export function RegisterPage() {
  const { signUp, isConfigured, configError } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";

  const [step, setStep] = useState<"details" | "language">("details");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState("en-IN");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleNextStep(event: FormEvent<HTMLFormElement>) {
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
        return;
      }
      setStep("language");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check username availability.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateAccount() {
    setError(null);
    setSubmitting(true);
    try {
      await signUp(password, fullName, username.trim().toLowerCase(), preferredLanguage);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create account.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className={`auth-card ${step === "language" ? "auth-card-wide" : ""}`}>
        <div className="auth-brand">
          <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">a little closer, every day</div>
          </div>
        </div>

        {step === "details" ? (
          <>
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

            <form className="auth-form" onSubmit={handleNextStep}>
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
                {submitting ? <Loader2 size={16} className="spin" /> : <Globe size={16} />}
                {submitting ? "Checking..." : "Next: Choose language"}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="auth-title">Choose your preferred language</h1>
            <p className="auth-subtitle">
              Choose the language you feel most comfortable reading and speaking. MyFamily will
              personalize translations and voice features for you.
            </p>

            {error && (
              <div className="status-banner status-error" role="alert">
                {error}
              </div>
            )}

            <div
              className="lang-picker-grid"
              role="radiogroup"
              aria-label="Preferred language"
            >
              {SUPPORTED_LANGUAGES.map((lang) => {
                const selected = preferredLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`lang-picker-card ${selected ? "is-selected" : ""}`}
                    onClick={() => setPreferredLanguage(lang.code)}
                    disabled={submitting}
                  >
                    <span className="lang-picker-native">{lang.nativeLabel}</span>
                    <span className="lang-picker-english">{lang.englishName}</span>
                    {selected && (
                      <span className="lang-picker-check" aria-hidden="true">
                        <Check size={14} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <p className="muted-copy" style={{ marginTop: 10, fontSize: 13 }}>
              All 11 languages support translation, voice input, spoken playback, Catch-Up AI, and
              the Family AI Companion. You can change this anytime in Settings.
            </p>

            <div className="form-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="button button-outline"
                disabled={submitting}
                onClick={() => {
                  setError(null);
                  setStep("details");
                }}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <button
                type="button"
                className="button button-dark auth-submit"
                style={{ flex: 1 }}
                disabled={submitting}
                onClick={() => void handleCreateAccount()}
              >
                {submitting ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
                {submitting ? "Creating account..." : "Create account"}
              </button>
            </div>
          </>
        )}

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
