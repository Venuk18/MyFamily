import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ChevronDown, ChevronUp, Loader2, ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { listDevAccounts } from "../lib/api";
import type { DevAccount } from "../lib/api";
import { useUiStore } from "../uiStore";

export function DevAccountSwitcher() {
  const { user, signIn, signOut } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const setActiveFamilyId = useUiStore((state) => state.setActiveFamilyId);

  const [open, setOpen] = useState(false);
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ["dev-accounts"],
    queryFn: listDevAccounts,
    enabled: import.meta.env.DEV,
    staleTime: 60_000,
  });

  if (!import.meta.env.DEV) return null;
  const accounts = accountsQuery.data ?? [];
  if (accounts.length === 0) return null;

  async function handleSwitch(account: DevAccount) {
    if (account.password === "<existing-password-preserved>") {
      setError(`Password for @${account.username} is not stored locally.`);
      return;
    }
    setError(null);
    setSwitchingEmail(account.email);
    try {
      if (user) {
        await signOut();
      }
      setActiveFamilyId(null);
      queryClient.clear();
      await signIn(account.email, account.password);
      setOpen(false);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch account.");
    } finally {
      setSwitchingEmail(null);
    }
  }

  return (
    <div className="dev-switcher">
      <button
        type="button"
        className="dev-switcher-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <ArrowLeftRight size={14} />
        <span>Dev Switcher ({accounts.length})</span>
        {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      </button>

      {open && (
        <div className="dev-switcher-panel">
          <div className="dev-switcher-head">
            <strong>Development Test Accounts</strong>
            <small>Uses real Supabase Auth sign-out + sign-in</small>
          </div>

          {error && (
            <div className="status-banner status-error" role="alert">
              <ShieldAlert size={14} /> {error}
            </div>
          )}

          <div className="dev-switcher-list">
            {accounts.map((acct) => {
              const isCurrent = user?.id === acct.user_id || user?.email === acct.email;
              const isBusy = switchingEmail === acct.email;

              return (
                <button
                  key={acct.user_id}
                  type="button"
                  className={`dev-account-btn ${isCurrent ? "dev-account-active" : ""}`}
                  disabled={Boolean(switchingEmail) || isCurrent}
                  onClick={() => handleSwitch(acct)}
                >
                  <div className="dev-account-info">
                    <strong>{acct.full_name}</strong>
                    <span>@{acct.username}</span>
                  </div>
                  {isBusy ? (
                    <Loader2 size={14} className="spin" />
                  ) : isCurrent ? (
                    <span className="dev-current-tag">Active</span>
                  ) : (
                    <span className="dev-switch-tag">Switch</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
