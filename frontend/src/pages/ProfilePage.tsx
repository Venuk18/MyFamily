import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, LogOut, Save } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getMyProfile, updateMyProfile } from "../lib/api";

export function ProfilePage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });

  const [fullName, setFullName] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (profileQuery.data) {
      setFullName(profileQuery.data.full_name);
    }
  }, [profileQuery.data]);

  const updateMutation = useMutation({
    mutationFn: (name: string) => updateMyProfile({ full_name: name }),
    onSuccess: async () => {
      setFeedback({ type: "success", text: "Profile updated." });
      await queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      await queryClient.invalidateQueries({ queryKey: ["family-members"] });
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
      setFeedback({ type: "error", text: "Full name cannot be empty." });
      return;
    }
    updateMutation.mutate(fullName.trim());
  }

  async function handleLogout() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return (
    <div className="page-narrow">
      <div className="eyebrow"><span className="eyebrow-line" /> YOUR PROFILE</div>
      <h1 className="page-title">Account settings</h1>
      <p className="page-subtitle">Manage how your family sees you across My Family.</p>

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
            <label className="field">
              <span>Email address</span>
              <input type="email" value={profileQuery.data.email} disabled />
            </label>

            <label className="field">
              <span>Full name</span>
              <input
                type="text"
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={updateMutation.isPending}
              />
            </label>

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
