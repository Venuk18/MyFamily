import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Search, Users, UsersRound } from "lucide-react";
import { listMyContacts } from "../../lib/api";
import type { AudienceOption, ContactRecord } from "../../lib/api";

type AudiencePickerCardProps = {
  promptText: string;
  options: AudienceOption[];
  disabled?: boolean;
  onSelectAudience: (selection: {
    familyId: string;
    familyName: string;
    invitedUserIds?: string[];
    label: string;
  }) => void;
};

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "?";
}

export function AudiencePickerCard({
  promptText,
  options,
  disabled,
  onSelectAudience,
}: AudiencePickerCardProps) {
  const [mode, setMode] = useState<"groups" | "individuals">("groups");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const contactsQuery = useQuery({
    queryKey: ["my-contacts"],
    queryFn: () => listMyContacts(),
    enabled: mode === "individuals",
    staleTime: 60_000,
  });

  const contacts = contactsQuery.data ?? [];
  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      `${c.full_name} ${c.username ?? ""}`.toLowerCase().includes(q),
    );
  }, [contacts, search]);

  const selectedContacts: ContactRecord[] = useMemo(
    () => contacts.filter((c) => selectedIds.includes(c.id)),
    [contacts, selectedIds],
  );

  function toggleContact(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleConfirmIndividuals() {
    if (selectedContacts.length === 0) return;
    // Choose a shared group among selected contacts if one exists; otherwise fall back to first group.
    const groupCounts = new Map<string, number>();
    for (const c of selectedContacts) {
      for (const g of c.groups) {
        groupCounts.set(g.id, (groupCounts.get(g.id) ?? 0) + 1);
      }
    }
    let bestOption = options[0];
    let bestCount = -1;
    for (const opt of options) {
      const cnt = groupCounts.get(opt.id) ?? 0;
      if (cnt > bestCount) {
        bestCount = cnt;
        bestOption = opt;
      }
    }
    if (!bestOption) return;
    const names = selectedContacts.map((c) => c.full_name.split(" ")[0]).join(", ");
    onSelectAudience({
      familyId: bestOption.id,
      familyName: bestOption.name,
      invitedUserIds: selectedIds,
      label: selectedContacts.length === 1 ? names : `${selectedContacts.length} selected (${names})`,
    });
  }

  return (
    <div className="mf-audience-card" role="region" aria-label="Choose participants">
      <p className="mf-audience-title">{promptText}</p>

      <div className="mf-audience-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "groups"}
          className={`mf-audience-tab ${mode === "groups" ? "is-active" : ""}`}
          onClick={() => setMode("groups")}
          disabled={disabled}
        >
          <UsersRound size={14} aria-hidden="true" /> Entire group
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "individuals"}
          className={`mf-audience-tab ${mode === "individuals" ? "is-active" : ""}`}
          onClick={() => setMode("individuals")}
          disabled={disabled}
        >
          <Users size={14} aria-hidden="true" /> Individual members
        </button>
      </div>

      {mode === "groups" ? (
        <div className="mf-audience-group-list">
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="mf-audience-group-btn"
              disabled={disabled}
              onClick={() =>
                onSelectAudience({
                  familyId: opt.id,
                  familyName: opt.name,
                  label: opt.name,
                })
              }
            >
              <span className="mf-audience-avatar" aria-hidden="true">
                {initials(opt.name)}
              </span>
              <span className="mf-audience-group-copy">
                <strong>{opt.name}</strong>
                <small>
                  {opt.kind === "friends" ? "Friends" : "Family"} · {opt.member_count}{" "}
                  {opt.member_count === 1 ? "member" : "members"}
                </small>
              </span>
              <span className="mf-audience-cta">Select →</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="mf-audience-individual">
          <div className="mf-audience-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search people by name or username..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search members"
            />
          </div>

          {selectedContacts.length > 0 && (
            <div className="mf-selected-chips" aria-label="Selected members">
              {selectedContacts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="mf-selected-chip"
                  onClick={() => toggleContact(c.id)}
                >
                  <span>{c.full_name.split(" ")[0]}</span>
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}

          {contactsQuery.isPending ? (
            <div className="mf-audience-loading">
              <Loader2 size={14} className="spin" aria-hidden="true" /> Loading contacts...
            </div>
          ) : filteredContacts.length === 0 ? (
            <p className="mf-audience-empty">No matching contacts found.</p>
          ) : (
            <div className="mf-audience-contacts">
              {filteredContacts.map((c) => {
                const picked = selectedIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`mf-audience-contact-row ${picked ? "is-picked" : ""}`}
                    onClick={() => toggleContact(c.id)}
                  >
                    <span className="mf-audience-avatar sm" aria-hidden="true">
                      {initials(c.full_name)}
                    </span>
                    <span className="mf-audience-group-copy">
                      <strong>{c.full_name}</strong>
                      <small>
                        {c.username ? `@${c.username}` : ""}
                        {c.groups.length > 0
                          ? `${c.username ? " · " : ""}${c.groups.map((g) => g.name).join(", ")}`
                          : ""}
                      </small>
                    </span>
                    <span className={`mf-check-circle ${picked ? "is-checked" : ""}`} aria-hidden="true">
                      {picked && <Check size={12} />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            className="button button-dark mf-audience-confirm"
            disabled={disabled || selectedContacts.length === 0}
            onClick={handleConfirmIndividuals}
          >
            Continue with {selectedContacts.length}{" "}
            {selectedContacts.length === 1 ? "person" : "people"}
          </button>
        </div>
      )}
    </div>
  );
}
