import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Crown,
  Loader2,
  LogOut,
  MailPlus,
  Save,
  Shield,
  Trash2,
  User,
  UserMinus,
  UsersRound,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  createInvitation,
  listFamilies,
  listFamilyMembers,
  listInvitations,
  removeFamilyMember,
  revokeInvitation,
  updateFamilySettings,
  updateMemberRole,
} from "../lib/api";
import type { FamilyRole, InviteRole } from "../lib/api";
import { useUiStore } from "../uiStore";

export function FamilyMembersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const activeFamilyId = useUiStore((state) => state.activeFamilyId);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("member");
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [familyNameEdit, setFamilyNameEdit] = useState("");
  const [familyDescEdit, setFamilyDescEdit] = useState("");
  const [familyImageEdit, setFamilyImageEdit] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const families = familiesQuery.data ?? [];
  const currentFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;
  const familyId = currentFamily?.id ?? null;
  const isAdmin = currentFamily?.role === "owner" || currentFamily?.role === "admin";
  const isOwner = currentFamily?.role === "owner";

  useEffect(() => {
    if (currentFamily) {
      setFamilyNameEdit(currentFamily.name);
      setFamilyDescEdit(currentFamily.description ?? "");
      setFamilyImageEdit(currentFamily.image_url ?? "");
    }
  }, [currentFamily]);

  const settingsMutation = useMutation({
    mutationFn: () =>
      updateFamilySettings(familyId!, {
        name: familyNameEdit.trim(),
        description: familyDescEdit.trim(),
        image_url: familyImageEdit.trim() || null,
      }),
    onSuccess: async () => {
      setFeedback({ type: "success", text: "Family settings updated." });
      await queryClient.invalidateQueries({ queryKey: ["families"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not update family settings.",
      });
    },
  });

  const membersQuery = useQuery({
    queryKey: ["family-members", familyId],
    queryFn: () => listFamilyMembers(familyId!),
    enabled: Boolean(familyId),
  });

  const invitationsQuery = useQuery({
    queryKey: ["family-invitations", familyId],
    queryFn: () => listInvitations(familyId!),
    enabled: Boolean(familyId && isAdmin),
  });

  const inviteMutation = useMutation({
    mutationFn: () =>
      createInvitation(familyId!, {
        email: inviteEmail.trim() || undefined,
        role: inviteRole,
        expires_in_days: 7,
      }),
    onSuccess: async (created) => {
      setInviteEmail("");
      setCreatedInviteUrl(created.invite_url);
      setCopied(false);
      setFeedback({ type: "success", text: "Invitation created! Share the link below." });
      await queryClient.invalidateQueries({ queryKey: ["family-invitations", familyId] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not create invitation.",
      });
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: InviteRole }) =>
      updateMemberRole(familyId!, userId, role),
    onSuccess: async () => {
      setFeedback({ type: "success", text: "Member role updated." });
      await queryClient.invalidateQueries({ queryKey: ["family-members", familyId] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not update member role.",
      });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (memberUserId: string) => removeFamilyMember(familyId!, memberUserId),
    onSuccess: async () => {
      setFeedback({ type: "success", text: "Member removed from family." });
      await queryClient.invalidateQueries({ queryKey: ["family-members", familyId] });
      await queryClient.invalidateQueries({ queryKey: ["families"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not remove member.",
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) => revokeInvitation(familyId!, invitationId),
    onSuccess: async () => {
      setFeedback({ type: "success", text: "Invitation revoked." });
      await queryClient.invalidateQueries({ queryKey: ["family-invitations", familyId] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Could not revoke invitation.",
      });
    },
  });

  function handleInviteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    inviteMutation.mutate();
  }

  async function handleCopyLink() {
    if (!createdInviteUrl) return;
    await navigator.clipboard.writeText(createdInviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (familiesQuery.isPending) {
    return (
      <div className="status-banner status-info">
        <Loader2 size={16} className="spin" /> Loading your family...
      </div>
    );
  }

  if (!currentFamily) {
    return (
      <div className="future-page">
        <div className="future-icon"><UsersRound size={25} /></div>
        <span className="eyebrow"><span className="eyebrow-line" /> NO FAMILY YET</span>
        <h1>Start or join a family space</h1>
        <p>Create your own family circle or join an existing one with an invitation link.</p>
        <div className="form-actions">
          <Link to="/families/new" className="button button-dark">Create a family</Link>
          <Link to="/join" className="button button-outline">Join with invite</Link>
        </div>
      </div>
    );
  }

  const members = membersQuery.data ?? [];
  const invitations = invitationsQuery.data ?? [];

  return (
    <div className="members-page">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> FAMILY CIRCLE</div>
          <h1>{currentFamily.name}</h1>
          <p className="welcome-subtitle">
            {members.length} {members.length === 1 ? "member" : "members"} · Your role:{" "}
            <strong>{currentFamily.role}</strong>
          </p>
        </div>
        <div className="form-actions">
          <Link to="/families/new" className="button button-outline">New family</Link>
          <Link to="/join" className="button button-outline">Join another</Link>
          {!isOwner && user?.id && (
            <button
              type="button"
              className="button button-outline"
              disabled={removeMutation.isPending}
              onClick={() => removeMutation.mutate(user.id)}
            >
              <LogOut size={14} /> Leave family
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`status-banner ${feedback.type === "success" ? "status-success" : "status-error"}`}
          role={feedback.type === "error" ? "alert" : "status"}
        >
          {feedback.text}
        </div>
      )}

      <div className="members-grid">
        <section className="panel members-panel">
          <div className="panel-heading">
            <div><h3>Family members</h3></div>
          </div>

          {membersQuery.isPending ? (
            <div className="status-banner status-info"><Loader2 size={15} className="spin" /> Loading members...</div>
          ) : membersQuery.isError ? (
            <div className="status-banner status-error">Could not load family members.</div>
          ) : (
            <div className="member-cards">
              {members.map((member) => {
                const isSelf = member.user_id === user?.id;
                const canRemove =
                  member.role !== "owner" &&
                  (isSelf || isOwner || (currentFamily.role === "admin" && member.role === "member"));

                return (
                  <div key={member.id} className="member-card-row">
                    <div className="avatar avatar-profile">
                      {(member.full_name || member.email || "?").charAt(0).toUpperCase()}
                    </div>
                    <div className="member-card-copy">
                      <strong>
                        {member.full_name} {isSelf && <small>(you)</small>}
                      </strong>
                      <span>{member.email}</span>
                    </div>

                    <div className="member-card-actions">
                      <RoleBadge role={member.role} />

                      {isOwner && member.role !== "owner" && (
                        <select
                          aria-label={`Role for ${member.full_name}`}
                          className="role-select"
                          value={member.role}
                          disabled={roleMutation.isPending}
                          onChange={(e) =>
                            roleMutation.mutate({
                              userId: member.user_id,
                              role: e.target.value as InviteRole,
                            })
                          }
                        >
                          <option value="member">member</option>
                          <option value="admin">admin</option>
                        </select>
                      )}

                      {canRemove && (
                        <button
                          type="button"
                          className="icon-button danger-icon"
                          title={isSelf ? "Leave family" : "Remove member"}
                          aria-label={isSelf ? "Leave family" : `Remove ${member.full_name}`}
                          disabled={removeMutation.isPending}
                          onClick={() => removeMutation.mutate(member.user_id)}
                        >
                          <UserMinus size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {isAdmin && (
          <section className="panel members-panel">
            <div className="panel-heading">
              <div><h3>Invite a family member</h3></div>
            </div>

            <form className="auth-form" onSubmit={handleInviteSubmit}>
              <label className="field">
                <span>Email address (optional)</span>
                <input
                  type="email"
                  placeholder="Leave blank for any email, or restrict to one"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  disabled={inviteMutation.isPending}
                />
              </label>

              <label className="field">
                <span>Role</span>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as InviteRole)}
                  disabled={inviteMutation.isPending}
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
              </label>

              <button className="button button-dark" type="submit" disabled={inviteMutation.isPending}>
                {inviteMutation.isPending ? <Loader2 size={15} className="spin" /> : <MailPlus size={15} />}
                {inviteMutation.isPending ? "Generating invite..." : "Generate secure invite"}
              </button>
            </form>

            {createdInviteUrl && (
              <div className="invite-link-box">
                <small>SHARE THIS INVITE LINK (SHOWN ONCE)</small>
                <div className="invite-link-row">
                  <code>{createdInviteUrl}</code>
                  <button type="button" className="button button-outline" onClick={handleCopyLink}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}

            <div className="invitations-list">
              <h4>Recent invitations</h4>
              {invitationsQuery.isPending ? (
                <p className="muted-copy">Loading invitations...</p>
              ) : invitations.length === 0 ? (
                <p className="muted-copy">No invitations sent yet.</p>
              ) : (
                invitations.map((inv) => (
                  <div key={inv.id} className="invite-item">
                    <div>
                      <strong>{inv.email || "Open invite link"}</strong>
                      <span>
                        Role: {inv.role} · Status: <b>{inv.status}</b>
                      </span>
                    </div>
                    {inv.status === "pending" && (
                      <button
                        type="button"
                        className="icon-button danger-icon"
                        aria-label="Revoke invitation"
                        disabled={revokeMutation.isPending}
                        onClick={() => revokeMutation.mutate(inv.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {isAdmin && (
          <section className="panel members-panel">
            <div className="panel-heading">
              <div><h3>Family settings</h3></div>
            </div>
            <form
              className="auth-form"
              onSubmit={(e) => {
                e.preventDefault();
                setFeedback(null);
                settingsMutation.mutate();
              }}
            >
              <label className="field">
                <span>Family name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={familyNameEdit}
                  onChange={(e) => setFamilyNameEdit(e.target.value)}
                  disabled={settingsMutation.isPending}
                />
              </label>
              <label className="field">
                <span>Description</span>
                <input
                  type="text"
                  maxLength={300}
                  value={familyDescEdit}
                  onChange={(e) => setFamilyDescEdit(e.target.value)}
                  disabled={settingsMutation.isPending}
                />
              </label>
              <label className="field">
                <span>Family image URL</span>
                <input
                  type="url"
                  maxLength={500}
                  value={familyImageEdit}
                  onChange={(e) => setFamilyImageEdit(e.target.value)}
                  disabled={settingsMutation.isPending}
                />
              </label>
              <button className="button button-dark" type="submit" disabled={settingsMutation.isPending}>
                {settingsMutation.isPending ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                {settingsMutation.isPending ? "Saving..." : "Save family settings"}
              </button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}

function RoleBadge({ role }: { role: FamilyRole }) {
  const Icon = role === "owner" ? Crown : role === "admin" ? Shield : User;
  return (
    <span className={`role-badge role-${role}`}>
      <Icon size={12} /> {role}
    </span>
  );
}
