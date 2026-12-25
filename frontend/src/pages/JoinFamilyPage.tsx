import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Heart, Loader2, UserPlus } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { acceptInvitation, verifyInvitation } from "../lib/api";
import type { InvitationPreview } from "../lib/api";
import { useUiStore } from "../uiStore";

export function JoinFamilyPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setActiveFamilyId = useUiStore((state) => state.setActiveFamilyId);
  const [searchParams, setSearchParams] = useSearchParams();

  const initialToken = searchParams.get("token") ?? "";
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [activeToken, setActiveToken] = useState(initialToken);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeToken.trim()) {
      setPreview(null);
      setVerifyError(null);
      return;
    }

    let cancelled = false;
    setVerifying(true);
    setVerifyError(null);
    verifyInvitation(activeToken.trim())
      .then((data) => {
        if (!cancelled) setPreview(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          setVerifyError(err instanceof Error ? err.message : "Invalid invitation token.");
        }
      })
      .finally(() => {
        if (!cancelled) setVerifying(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeToken]);

  const acceptMutation = useMutation({
    mutationFn: (token: string) => acceptInvitation(token),
    onSuccess: async (result) => {
      setJoinError(null);
      setActiveFamilyId(result.family_id);
      await queryClient.invalidateQueries({ queryKey: ["families"] });
      await queryClient.invalidateQueries({ queryKey: ["family-members", result.family_id] });
      setJoinSuccess(
        result.already_member
          ? `You're already a member of ${result.family_name}.`
          : `Welcome to ${result.family_name}!`,
      );
      setTimeout(() => navigate("/members"), 1200);
    },
    onError: (err) => {
      setJoinError(err instanceof Error ? err.message : "Could not join family.");
    },
  });

  function handleCheckToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) return;
    setSearchParams({ token: cleaned });
    setActiveToken(cleaned);
  }

  const redirectTarget = `/join${activeToken ? `?token=${encodeURIComponent(activeToken)}` : ""}`;

  return (
    <div className={user ? "page-narrow" : "auth-shell"}>
      <div className={user ? "panel form-panel" : "auth-card"}>
        {!user && (
          <div className="auth-brand">
            <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
            <div>
              <div className="brand-name">my family</div>
              <div className="brand-caption">a little closer, every day</div>
            </div>
          </div>
        )}

        <div className="eyebrow"><span className="eyebrow-line" /> FAMILY INVITATION</div>
        <h1 className="page-title">Join a family</h1>
        <p className="page-subtitle">
          Enter your invitation token or open an invite link to join your family&apos;s private space.
        </p>

        <form className="inline-token-form" onSubmit={handleCheckToken}>
          <input
            type="text"
            placeholder="Paste invitation token"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            aria-label="Invitation token"
          />
          <button className="button button-outline" type="submit" disabled={verifying}>
            {verifying ? <Loader2 size={15} className="spin" /> : "Verify"}
          </button>
        </form>

        {verifying && (
          <div className="status-banner status-info">
            <Loader2 size={15} className="spin" /> Checking invitation...
          </div>
        )}

        {verifyError && (
          <div className="status-banner status-error" role="alert">
            {verifyError}
          </div>
        )}

        {joinError && (
          <div className="status-banner status-error" role="alert">
            {joinError}
          </div>
        )}

        {joinSuccess && (
          <div className="status-banner status-success" role="status">
            <Check size={15} /> {joinSuccess}
          </div>
        )}

        {preview && !joinSuccess && (
          <div className="invite-preview-box">
            <div>
              <small>INVITED TO</small>
              <strong>{preview.family_name}</strong>
              <span>
                Role: <b>{preview.role}</b>
                {preview.email ? ` · For ${preview.email}` : ""}
              </span>
            </div>

            {authLoading ? (
              <div className="status-banner status-info">Checking your session...</div>
            ) : user ? (
              <button
                className="button button-dark"
                type="button"
                disabled={acceptMutation.isPending}
                onClick={() => acceptMutation.mutate(activeToken)}
              >
                {acceptMutation.isPending ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
                {acceptMutation.isPending ? "Joining family..." : `Join ${preview.family_name}`}
              </button>
            ) : (
              <div className="invite-auth-actions">
                <p>Sign in or create an account to accept this invitation.</p>
                <div className="form-actions">
                  <Link
                    to={`/login?redirect=${encodeURIComponent(redirectTarget)}`}
                    className="button button-dark"
                  >
                    Sign in to join
                  </Link>
                  <Link
                    to={`/register?redirect=${encodeURIComponent(redirectTarget)}`}
                    className="button button-outline"
                  >
                    Create account
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
