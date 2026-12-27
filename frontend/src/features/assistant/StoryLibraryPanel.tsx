import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { BookOpen, ChevronLeft, ChevronRight, Loader2, Sparkles, X } from "lucide-react";
import { contributeToStory, listFamilyStories } from "../../lib/api";

type StoryLibraryPanelProps = {
  familyId: string;
  familyName: string;
  onClose: () => void;
};

export function StoryLibraryPanel({ familyId, familyName, onClose }: StoryLibraryPanelProps) {
  const queryClient = useQueryClient();
  const prefersReduced = useReducedMotion();
  const storiesQuery = useQuery({
    queryKey: ["family-stories", familyId],
    queryFn: () => listFamilyStories(familyId),
  });

  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [contribution, setContribution] = useState("");
  const [twistPrompt, setTwistPrompt] = useState("");
  const [withAiNext, setWithAiNext] = useState(true);
  const [chapterIndex, setChapterIndex] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLButtonElement>("button")?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]',
      ));
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      previous?.focus();
    };
  }, []);

  const contributeMutation = useMutation({
    mutationFn: ({ storyId }: { storyId: string }) =>
      contributeToStory(storyId, {
        content: contribution.trim(),
        twist_prompt: twistPrompt.trim() || null,
        generate_ai_continuation: withAiNext,
      }),
    onSuccess: async () => {
      setContribution("");
      setTwistPrompt("");
      setChapterIndex(null);
      await queryClient.invalidateQueries({ queryKey: ["family-stories", familyId] });
    },
  });

  const stories = storiesQuery.data ?? [];
  const selectedStory = stories.find((s) => s.id === activeStoryId) ?? stories[0] ?? null;

  function handleContribute(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedStory || !contribution.trim() || contributeMutation.isPending) return;
    contributeMutation.mutate({ storyId: selectedStory.id });
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Collaborative stories">
      <div className="panel modal-card story-library-card" ref={dialogRef}>
        <div className="panel-heading">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BookOpen size={16} aria-hidden="true" />
            <h3>Collaborative Stories · {familyName}</h3>
          </div>
          <button type="button" className="icon-button" aria-label="Close stories" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <p className="muted-copy" style={{ marginTop: 6, fontSize: 12 }}>
          All stories here are fictional creative collaborations — separate from verified family memories.
        </p>

        {storiesQuery.isPending ? (
          <div className="status-banner status-info" style={{ marginTop: 12 }}>
            <Loader2 size={14} className="spin" aria-hidden="true" /> Loading stories...
          </div>
        ) : storiesQuery.isError ? (
          <div className="status-banner status-error" role="alert" style={{ marginTop: 12 }}>
            {storiesQuery.error instanceof Error ? storiesQuery.error.message : "Could not load stories."}
          </div>
        ) : stories.length === 0 ? (
          <div className="chat-empty-state" style={{ padding: "28px 12px" }}>
            <BookOpen size={24} aria-hidden="true" />
            <strong>No saved stories yet</strong>
            <p>Ask the assistant to tell a story and click &quot;Save Story&quot; to start collaborating!</p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
            {stories.length > 1 && (
              <div className="suggested-questions" style={{ margin: 0 }}>
                {stories.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`question-chip ${selectedStory?.id === st.id ? "discovery-chip-active" : ""}`}
                    onClick={() => { setActiveStoryId(st.id); setChapterIndex(null); }}
                  >
                    {st.title}
                  </button>
                ))}
              </div>
            )}

            {selectedStory && (
              <div className="story-reader">
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <strong>{selectedStory.title}</strong>
                  <span className="role-badge role-member">Fictional · {selectedStory.genre}</span>
                  <span className="role-badge role-admin">{selectedStory.chapters.length} chapters</span>
                </div>
                {selectedStory.premise && <p className="muted-copy">{selectedStory.premise}</p>}

                {selectedStory.chapters.length > 1 && (
                  <nav className="story-chapter-nav" aria-label="Chapter navigation">
                    <button type="button" className="button button-outline"
                      onClick={() => setChapterIndex(Math.max(0, (chapterIndex ?? 0) - 1))}
                      disabled={chapterIndex === null || chapterIndex === 0}>
                      <ChevronLeft size={15} aria-hidden="true" /> Previous
                    </button>
                    <select aria-label="Read chapter" value={chapterIndex ?? "all"}
                      onChange={(e) => setChapterIndex(e.target.value === "all" ? null : Number(e.target.value))}>
                      <option value="all">All chapters</option>
                      {selectedStory.chapters.map((ch, index) => (
                        <option key={ch.id} value={index}>Chapter {ch.chapter_number}</option>
                      ))}
                    </select>
                    <button type="button" className="button button-outline"
                      onClick={() => setChapterIndex(chapterIndex === null ? 0 : chapterIndex + 1)}
                      disabled={chapterIndex === selectedStory.chapters.length - 1}>
                      Next <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </nav>
                )}
                <div className="story-chapters">
                  {selectedStory.chapters.map((ch, index) => (chapterIndex === null || chapterIndex === index) && (
                    <motion.div
                      key={ch.id}
                      className="story-chapter"
                      style={{ borderLeft: `3px solid ${ch.is_ai_generated ? "#61715d" : "#c8795e"}` }}
                      initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                    >
                      <div className="story-chapter-head">
                        <strong>Chapter {ch.chapter_number} · {ch.author_name}</strong>
                        <span>{ch.is_ai_generated ? "AI Storyteller" : "Member Contribution"}</span>
                      </div>
                      <p style={{ whiteSpace: "pre-wrap" }}>{ch.content}</p>
                      {ch.twist_prompt && (
                        <p className="muted-copy" style={{ marginTop: 6, fontSize: 12 }}>
                          <strong>Next twist idea:</strong> {ch.twist_prompt}
                        </p>
                      )}
                    </motion.div>
                  ))}
                </div>

                <form className="auth-form" onSubmit={handleContribute}>
                  {contributeMutation.isError && (
                    <div className="status-banner status-error" role="alert">
                      {contributeMutation.error instanceof Error
                        ? contributeMutation.error.message
                        : "Could not add chapter."}
                    </div>
                  )}
                  <label className="field">
                    <span>Add your chapter or twist</span>
                    <textarea
                      rows={4}
                      required
                      placeholder="Write what happens next in this fictional story..."
                      value={contribution}
                      onChange={(e) => setContribution(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>Optional twist prompt for AI</span>
                    <input
                      type="text"
                      placeholder="e.g. A friendly parrot steals the key!"
                      value={twistPrompt}
                      onChange={(e) => setTwistPrompt(e.target.value)}
                    />
                  </label>
                  <label className="participant-check-item">
                    <input
                      type="checkbox"
                      checked={withAiNext}
                      onChange={(e) => setWithAiNext(e.target.checked)}
                    />
                    <span>Also generate an AI continuation chapter</span>
                  </label>
                  {contributeMutation.isSuccess && <div className="status-banner status-success" role="status">Chapter added to the story.</div>}
                  <button type="submit" className="button button-dark" disabled={contributeMutation.isPending}>
                    {contributeMutation.isPending ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                    {contributeMutation.isPending ? "Adding chapter..." : "Add Chapter"}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
