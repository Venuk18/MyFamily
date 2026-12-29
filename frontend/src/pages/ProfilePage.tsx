import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2, LogOut, Save } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getLanguageCapabilities, getMyProfile, SUPPORTED_LANGUAGES, updateMyProfile } from "../lib/api";

export function ProfilePage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });

  const capabilitiesQuery = useQuery({
    queryKey: ["voice-languages"],
    queryFn: getLanguageCapabilities,
    staleTime: 1000 * 60 * 30,
  });

  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState("en-IN");
  const [copiedId, setCopiedId] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (profileQuery.data) {
      setUsername(profileQuery.data.username ?? "");
      setFullName(profileQuery.data.full_name);
      setAvatarUrl(profileQuery.data.avatar_url ?? "");
      setPreferredLanguage(profileQuery.data.preferred_language ?? "en-IN");
    }
  }, [profileQuery.data]);

  const updateMutation = useMutation({
    mutationFn: () =>
      updateMyProfile({
        full_name: fullName.trim(),
        username: username.trim() ? username.trim().toLowerCase() : undefined,
        avatar_url: avatarUrl.trim() || null,
        preferred_language: preferredLanguage,
      }),
    onSuccess: async () => {
      setFeedback({ type: "success", text: "Profile updated. Translations and voice will use your saved language." });
      await queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      await queryClient.invalidateQueries({ queryKey: ["family-members"] });
      await queryClient.invalidateQueries({ queryKey: ["real-conversations"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not update profile.",
      });
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    if (!fullName.trim()) {
      setFeedback({ type: "error", text: "Display name cannot be empty." });
      return;
    }
    updateMutation.mutate();
  }

  async function handleLogout() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return (
    <div className="page-narrow">
      <div className="eyebrow"><span className="eyebrow-line" /> YOUR PROFILE</div>
      <h1 className="page-title">Account settings</h1>
      <p className="page-subtitle">Manage your unique username, display name, and profile image.</p>

      <div className="panel form-panel">
        {profileQuery.isPending && (
          <div className="status-banner status-info">
            <Loader2 size={15} className="spin" /> Loading profile...
          </div>
        )}

        {feedback && (
          <div
            className={`status-banner ${feedback.type === "success" ? "status-success" : "status-error"}`}
            role={feedback.type === "error" ? "alert" : "status"}
          >
            {feedback.text}
          </div>
        )}

        {profileQuery.data && (
          <form className="auth-form" onSubmit={handleSubmit}>
            <div className="field">
              <span>Your MyFamily User ID (share to start a direct chat)</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="text"
                  readOnly
                  aria-label="MyFamily User ID"
                  value={profileQuery.data.id}
                  style={{ flex: 1, fontFamily: "monospace", fontSize: 12 }}
                />
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => {
                    navigator.clipboard?.writeText(profileQuery.data!.id).catch(() => {});
                    setCopiedId(true);
                    window.setTimeout(() => setCopiedId(false), 2000);
                  }}
                >
                  {copiedId ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedId ? "Copied" : "Copy ID"}
                </button>
              </div>
            </div>

            <label className="field">
              <span>Email address</span>
              <input type="email" value={profileQuery.data.email} disabled />
            </label>

            <label className="field">
              <span>Unique username</span>
              <input
                type="text"
                placeholder="e.g. arjun_sharma"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                disabled={updateMutation.isPending}
              />
            </label>

            <label className="field">
              <span>Display name</span>
              <input
                type="text"
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={updateMutation.isPending}
              />
            </label>

            <label className="field">
              <span>Profile image URL (optional)</span>
              <input
                type="url"
                placeholder="https://..."
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                disabled={updateMutation.isPending}
              />
            </label>

            <label className="field">
              <span>Preferred language for translations, Catch-Up AI &amp; voice</span>
              <select
                aria-label="Preferred language"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                disabled={updateMutation.isPending}
                style={{ minHeight: 46, fontSize: 15 }}
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              {(() => {
                const cap = capabilitiesQuery.data?.languages.find((l) => l.code === preferredLanguage);
                if (!cap) return null;
                return (
                  <div className="lang-cap-row" aria-live="polite">
                    <span className={`lang-cap-pill ${cap.translation_supported ? "is-ok" : "is-warn"}`}>
                      Translate {cap.translation_supported ? "✓" : "Unavailable"}
                    </span>
                    <span className={`lang-cap-pill ${cap.stt_supported ? "is-ok" : "is-warn"}`}>
                      Voice In {cap.stt_supported ? "✓" : "Unavailable"}
                    </span>
                    <span className={`lang-cap-pill ${cap.tts_supported ? "is-ok" : "is-warn"}`}>
                      Speak {cap.tts_supported ? "✓" : "Unavailable"}
                    </span>
                    {cap.note && <span className="muted-copy" style={{ fontSize: 12 }}>{cap.note}</span>}
                  </div>
                );
              })()}
            </label>

            {profileQuery.data.created_at && (
              <p className="muted-copy">
                Member since {new Date(profileQuery.data.created_at).toLocaleDateString()}
              </p>
            )}

            <div className="form-actions">
              <button className="button button-dark" type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                {updateMutation.isPending ? "Saving..." : "Save changes"}
              </button>
              <button className="button button-outline" type="button" onClick={handleLogout}>
                <LogOut size={15} /> Sign out
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
