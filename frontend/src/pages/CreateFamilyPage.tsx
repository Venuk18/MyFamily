import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2, UsersRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { createFamily } from "../lib/api";
import type { GroupKind } from "../lib/api";
import { useUiStore } from "../uiStore";

export function CreateFamilyPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setActiveFamilyId = useUiStore((state) => state.setActiveFamilyId);

  const [name, setName] = useState("");
  const [kind, setKind] = useState<GroupKind>("family");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      createFamily({
        name: name.trim(),
        kind,
        description: description.trim(),
        image_url: imageUrl.trim() || null,
      }),
    onSuccess: async (family) => {
      setActiveFamilyId(family.id);
      await queryClient.invalidateQueries({ queryKey: ["families"] });
      navigate("/members");
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Could not create family.");
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Please enter a family name.");
      return;
    }
    mutation.mutate();
  }

  return (
    <div className="page-narrow">
      <div className="eyebrow"><span className="eyebrow-line" /> NEW FAMILY SPACE</div>
      <h1 className="page-title">Create your family</h1>
      <p className="page-subtitle">
        Give your shared home a name, description, and optional photo. You&apos;ll start as the family owner.
      </p>

      <div className="panel form-panel">
        {error && (
          <div className="status-banner status-error" role="alert">
            {error}
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Group type</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as GroupKind)} disabled={mutation.isPending}>
              <option value="family">Family Group</option>
              <option value="friends">Friends Group</option>
            </select>
          </label>

          <label className="field">
            <span>Group name</span>
            <input
              type="text"
              required
              maxLength={80}
              placeholder="e.g. The Sharmas"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={mutation.isPending}
            />
          </label>

          <label className="field">
            <span>Description (optional)</span>
            <input
              type="text"
              maxLength={300}
              placeholder="e.g. Our private space for Sunday plans and memories"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={mutation.isPending}
            />
          </label>

          <label className="field">
            <span>Family image URL (optional)</span>
            <input
              type="url"
              maxLength={500}
              placeholder="https://..."
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              disabled={mutation.isPending}
            />
          </label>

          <div className="form-actions">
            <button className="button button-dark" type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <Loader2 size={16} className="spin" /> : <UsersRound size={16} />}
              {mutation.isPending ? "Creating family..." : "Create family"}
            </button>
            <Link to="/join" className="button button-outline">
              Have an invite? Join instead <ArrowRight size={15} />
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
