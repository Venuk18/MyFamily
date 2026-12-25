import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2, UsersRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { createFamily } from "../lib/api";
import { useUiStore } from "../uiStore";

export function CreateFamilyPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setActiveFamilyId = useUiStore((state) => state.setActiveFamilyId);

  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (familyName: string) => createFamily(familyName),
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
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Please enter a family name.");
      return;
    }
    mutation.mutate(trimmed);
  }

  return (
    <div className="page-narrow">
      <div className="eyebrow"><span className="eyebrow-line" /> NEW FAMILY SPACE</div>
      <h1 className="page-title">Create your family</h1>
      <p className="page-subtitle">
        Give your shared home a name. You&apos;ll start as the family owner and can invite others right away.
      </p>

      <div className="panel form-panel">
        {error && (
          <div className="status-banner status-error" role="alert">
            {error}
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Family name</span>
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
