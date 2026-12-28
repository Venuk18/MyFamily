import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Loader2, Search, UserPlus, UsersRound, X } from "lucide-react";
import { createConversation, listMyContacts, lookupUserById } from "../lib/api";
import type { ContactRecord, ConversationRecord, UserLookupResult } from "../lib/api";

type NewChatPickerModalProps = {
  onClose: () => void;
  onOpenedConversation: (conv: ConversationRecord) => void;
};

function getInitials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

const AVATAR_COLORS = ["#2d6a4f", "#d97757", "#3b82f6", "#7c3aed", "#0d9488", "#b45309"];

function avatarColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function NewChatPickerModal({
  onClose,
  onOpenedConversation,
}: NewChatPickerModalProps) {
  const [step, setStep] = useState<"contacts" | "group_members" | "group_name">("contacts");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<UserLookupResult | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  const contactsQuery = useQuery({
    queryKey: ["my-contacts"],
    queryFn: () => listMyContacts(),
    staleTime: 60_000,
  });

  const contacts = contactsQuery.data ?? [];
  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      `${c.full_name} ${c.username ?? ""} ${c.groups.map((g) => g.name).join(" ")}`
        .toLowerCase()
        .includes(q),
    );
  }, [contacts, search]);

  const recentContacts = useMemo(
    () => filteredContacts.filter((c) => Boolean(c.last_chatted_at)),
    [filteredContacts],
  );
  const familyContacts = useMemo(
    () => filteredContacts.filter((c) => !c.last_chatted_at),
    [filteredContacts],
  );

  const selectedContacts: ContactRecord[] = useMemo(
    () => contacts.filter((c) => selectedIds.includes(c.id)),
    [contacts, selectedIds],
  );

  const startDirectMutation = useMutation({
    mutationFn: (peerId: string) =>
      createConversation({
        kind: "direct",
        participant_ids: [peerId],
      }),
    onSuccess: (conv) => {
      onOpenedConversation(conv);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : "Could not open chat.");
    },
  });

  const createGroupMutation = useMutation({
    mutationFn: () => {
      const groupCounts = new Map<string, number>();
      for (const c of selectedContacts) {
        for (const g of c.groups) {
          groupCounts.set(g.id, (groupCounts.get(g.id) ?? 0) + 1);
        }
      }
      let bestFamilyId: string | null = null;
      let bestCount = 0;
      for (const [fid, count] of groupCounts.entries()) {
        if (count > bestCount) {
          bestCount = count;
          bestFamilyId = fid;
        }
      }
      return createConversation({
        kind: "group",
        title: groupTitle.trim(),
        family_id: bestFamilyId,
        participant_ids: selectedIds,
      });
    },
    onSuccess: (conv) => {
      onOpenedConversation(conv);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : "Could not create group.");
    },
  });

  function toggleMember(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleExactLookup() {
    const cleaned = search.trim().replace(/^@/, "");
    if (!cleaned) return;
    setLookupLoading(true);
    setErrorMsg(null);
    setLookupResult(null);
    try {
      const res = await lookupUserById(cleaned);
      setLookupResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "No user found with that ID or username.");
    } finally {
      setLookupLoading(false);
    }
  }

  const busy = startDirectMutation.isPending || createGroupMutation.isPending;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="New conversation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mf-picker-modal">
        <header className="mf-picker-header">
          {step !== "contacts" ? (
            <button
              type="button"
              className="icon-button"
              aria-label="Back"
              onClick={() => {
                setErrorMsg(null);
                setStep(step === "group_name" ? "group_members" : "contacts");
              }}
            >
              <ArrowLeft size={18} />
            </button>
          ) : null}
          <div>
            <h3>
              {step === "contacts"
                ? "New Chat"
                : step === "group_members"
                  ? "Add group members"
                  : "Name your group"}
            </h3>
            <small>
              {step === "contacts"
                ? "Tap someone to chat right away"
                : step === "group_members"
                  ? `${selectedIds.length} selected`
                  : `${selectedIds.length} members selected`}
            </small>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            style={{ marginLeft: "auto" }}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        {errorMsg && (
          <div className="status-banner status-error" role="alert" style={{ margin: "10px 16px 0" }}>
            {errorMsg}
          </div>
        )}

        {step === "group_name" ? (
          <div className="mf-picker-body" style={{ padding: 16 }}>
            <div className="mf-selected-chips" style={{ marginBottom: 14 }}>
              {selectedContacts.map((c) => (
                <span key={c.id} className="mf-selected-chip static">
                  {c.full_name.split(" ")[0]}
                </span>
              ))}
            </div>
            <label className="field">
              <span>Group name</span>
              <input
                type="text"
                autoFocus
                placeholder="e.g. Weekend Trip, Cousins Squad..."
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && groupTitle.trim() && !busy) {
                    createGroupMutation.mutate();
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="button button-dark"
              style={{ width: "100%", marginTop: 14 }}
              disabled={busy || !groupTitle.trim()}
              onClick={() => createGroupMutation.mutate()}
            >
              {createGroupMutation.isPending ? (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              ) : (
                <UsersRound size={15} aria-hidden="true" />
              )}
              Create group
            </button>
          </div>
        ) : (
          <>
            <div className="mf-picker-search-wrap">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                autoFocus
                aria-label="Search contacts by name or username"
                placeholder="Search name, @username, or paste User ID..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLookupResult(null);
                  setErrorMsg(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filteredContacts.length === 0 && search.trim()) {
                    e.preventDefault();
                    void handleExactLookup();
                  }
                }}
              />
              {search && (
                <button
                  type="button"
                  className="chat-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    setLookupResult(null);
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {step === "contacts" && !search.trim() && (
              <button
                type="button"
                className="mf-picker-new-group-row"
                onClick={() => {
                  setErrorMsg(null);
                  setSelectedIds([]);
                  setStep("group_members");
                }}
              >
                <span className="mf-picker-group-icon" aria-hidden="true">
                  <UsersRound size={18} />
                </span>
                <span>
                  <strong>New group</strong>
                  <small>Pick members first, then name your group</small>
                </span>
              </button>
            )}

            {step === "group_members" && selectedContacts.length > 0 && (
              <div className="mf-selected-chips" style={{ padding: "0 16px 10px" }}>
                {selectedContacts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="mf-selected-chip"
                    onClick={() => toggleMember(c.id)}
                  >
                    <span>{c.full_name.split(" ")[0]}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}

            <div className="mf-picker-list">
              {contactsQuery.isPending ? (
                <div className="mf-audience-loading" style={{ padding: 24 }}>
                  <Loader2 size={16} className="spin" aria-hidden="true" /> Loading contacts...
                </div>
              ) : (
                <>
                  {lookupResult && (
                    <button
                      type="button"
                      className="mf-picker-contact-row"
                      disabled={busy || lookupResult.is_self}
                      onClick={() => {
                        if (!lookupResult.is_self) {
                          startDirectMutation.mutate(lookupResult.id);
                        }
                      }}
                    >
                      <span
                        className="mf-picker-avatar"
                        style={{ background: avatarColor(lookupResult.id) }}
                      >
                        {getInitials(lookupResult.full_name)}
                      </span>
                      <span className="mf-picker-contact-copy">
                        <strong>{lookupResult.full_name}</strong>
                        <small>
                          {lookupResult.username ? `@${lookupResult.username}` : lookupResult.id}
                          {lookupResult.is_self ? " (This is you)" : " · Found via lookup"}
                        </small>
                      </span>
                      {!lookupResult.is_self && <span className="mf-picker-tap-hint">Chat</span>}
                    </button>
                  )}

                  {recentContacts.length > 0 && (
                    <>
                      <div className="mf-picker-section">RECENT</div>
                      {recentContacts.map((c) => (
                        <ContactRow
                          key={c.id}
                          contact={c}
                          selectable={step === "group_members"}
                          selected={selectedIds.includes(c.id)}
                          disabled={busy}
                          onClick={() => {
                            if (step === "group_members") {
                              toggleMember(c.id);
                            } else {
                              startDirectMutation.mutate(c.id);
                            }
                          }}
                        />
                      ))}
                    </>
                  )}

                  {familyContacts.length > 0 && (
                    <>
                      <div className="mf-picker-section">FAMILY &amp; GROUPS</div>
                      {familyContacts.map((c) => (
                        <ContactRow
                          key={c.id}
                          contact={c}
                          selectable={step === "group_members"}
                          selected={selectedIds.includes(c.id)}
                          disabled={busy}
                          onClick={() => {
                            if (step === "group_members") {
                              toggleMember(c.id);
                            } else {
                              startDirectMutation.mutate(c.id);
                            }
                          }}
                        />
                      ))}
                    </>
                  )}

                  {filteredContacts.length === 0 && !lookupResult && (
                    <div className="mf-picker-empty">
                      <UserPlus size={24} aria-hidden="true" />
                      {search.trim() ? (
                        <>
                          <p>No family or recent contact matched &ldquo;{search.trim()}&rdquo;.</p>
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={lookupLoading}
                            onClick={() => void handleExactLookup()}
                          >
                            {lookupLoading ? <Loader2 size={14} className="spin" /> : "Find by exact username or ID"}
                          </button>
                        </>
                      ) : (
                        <p>
                          No contacts yet. Join or create a family group, or search someone by their
                          MyFamily username or ID above.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {step === "group_members" && (
              <div className="mf-picker-footer">
                <button
                  type="button"
                  className="button button-dark"
                  style={{ width: "100%" }}
                  disabled={selectedIds.length === 0}
                  onClick={() => setStep("group_name")}
                >
                  Next: Name group ({selectedIds.length})
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ContactRow({
  contact,
  selectable,
  selected,
  disabled,
  onClick,
}: {
  contact: ContactRecord;
  selectable: boolean;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`mf-picker-contact-row ${selected ? "is-selected" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      <span
        className="mf-picker-avatar"
        style={{ background: avatarColor(contact.id) }}
        aria-hidden="true"
      >
        {getInitials(contact.full_name)}
      </span>
      <span className="mf-picker-contact-copy">
        <strong>{contact.full_name}</strong>
        <small>
          {contact.username ? `@${contact.username}` : ""}
          {contact.groups.length > 0
            ? `${contact.username ? " · " : ""}${contact.groups.map((g) => g.name).join(", ")}`
            : ""}
        </small>
      </span>
      {selectable ? (
        <span className={`mf-check-circle ${selected ? "is-checked" : ""}`} aria-hidden="true">
          {selected && <Check size={12} />}
        </span>
      ) : (
        <span className="mf-picker-tap-hint">Chat</span>
      )}
    </button>
  );
}
