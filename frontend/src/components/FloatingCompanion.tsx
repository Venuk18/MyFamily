import { useEffect, useRef, useState } from "react";
import type { FormEvent, PointerEvent as ReactPointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  CalendarPlus,
  Gamepad2,
  Loader2,
  MessageSquareHeart,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { askFamilyAssistant, listFamilies } from "../lib/api";
import { useUiStore } from "../uiStore";

const STORAGE_KEY = "myfamily_floating_companion_pos";
const ORB_SIZE = 54;

type Pos = { x: number; y: number };

function clampPos(x: number, y: number): Pos {
  if (typeof window === "undefined") return { x, y };
  const maxX = Math.max(12, window.innerWidth - ORB_SIZE - 12);
  const maxY = Math.max(12, window.innerHeight - ORB_SIZE - 76);
  return {
    x: Math.min(Math.max(12, x), maxX),
    y: Math.min(Math.max(12, y), maxY),
  };
}

function getInitialPos(): Pos | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Pos>;
    if (typeof parsed.x === "number" && typeof parsed.y === "number") {
      return clampPos(parsed.x, parsed.y);
    }
  } catch {
    // ignore storage error
  }
  return null;
}

export function FloatingCompanion() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prefersReduced = useReducedMotion();
  const activeFamilyId = useUiStore((s) => s.activeFamilyId);

  const familiesQuery = useQuery({ queryKey: ["families"], queryFn: listFamilies });
  const families = familiesQuery.data ?? [];
  const selectedFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;

  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(() => getInitialPos());
  const [quickInput, setQuickInput] = useState("");
  const [lastReply, setLastReply] = useState<string | null>(null);

  const dragStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    function onResize() {
      setPos((curr) => (curr ? clampPos(curr.x, curr.y) : null));
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const askMutation = useMutation({
    mutationFn: (question: string) => askFamilyAssistant(selectedFamily!.id, question),
    onSuccess: (res) => {
      setQuickInput("");
      setLastReply(res.reply);
      queryClient.invalidateQueries({
        queryKey: ["assistant-persisted-history", selectedFamily?.id],
      });
    },
    onError: (err) => {
      setLastReply(err instanceof Error ? err.message : "Could not reach assistant.");
    },
  });

  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStartRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragStartRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 6) {
      d.moved = true;
    }
    if (d.moved) {
      setPos(clampPos(d.originX + dx, d.originY + dy));
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragStartRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragStartRef.current = null;
    if (d.moved) {
      setPos((curr) => {
        if (curr) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(curr));
          } catch {
            // ignore
          }
        }
        return curr;
      });
    } else {
      setOpen((prev) => !prev);
    }
  }

  function handleQuickSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedFamily || !quickInput.trim() || askMutation.isPending) return;
    askMutation.mutate(quickInput.trim());
  }

  return (
    <>
      <motion.button
        type="button"
        className="floating-companion-btn eclipse-floating-btn"
        aria-label={open ? "Minimize MyFamily AI Companion" : "Open MyFamily AI Companion"}
        aria-expanded={open}
        style={
          pos
            ? { left: `${pos.x}px`, top: `${pos.y}px`, right: "auto", bottom: "auto" }
            : undefined
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        animate={prefersReduced ? undefined : { y: [0, -3, 0] }}
        transition={prefersReduced ? undefined : { duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
      >
        <span className="eclipse-mini-rim" aria-hidden="true" />
        <Sparkles size={18} aria-hidden="true" />
      </motion.button>

      {open && (
        <div
          className="floating-companion-panel panel"
          role="dialog"
          aria-label="MyFamily AI Companion"
        >
          <div className="panel-heading">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Sparkles size={15} aria-hidden="true" />
              <strong>MyFamily Companion</strong>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Close companion panel"
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          </div>

          <p className="muted-copy" style={{ margin: "6px 0 10px", fontSize: 12 }}>
            {selectedFamily
              ? `Connected to ${selectedFamily.name}. Ask anything or jump into an experience.`
              : "Ask anything or jump into an experience."}
          </p>

          <div className="floating-companion-actions">
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setOpen(false);
                navigate("/assistant");
              }}
            >
              <MessageSquareHeart size={14} aria-hidden="true" /> Chat with AI
            </button>
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setOpen(false);
                navigate("/catch-up");
              }}
            >
              <Sparkles size={14} aria-hidden="true" /> Catch Up
            </button>
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setOpen(false);
                navigate("/games");
              }}
            >
              <Gamepad2 size={14} aria-hidden="true" /> Play Together
            </button>
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setOpen(false);
                navigate("/activities");
              }}
            >
              <CalendarPlus size={14} aria-hidden="true" /> Create Activity
            </button>
          </div>

          {lastReply && (
            <div className="proposal-card" style={{ marginTop: 10, fontSize: 12.5 }}>
              {lastReply}
            </div>
          )}

          {selectedFamily && (
            <form className="floating-companion-form" onSubmit={handleQuickSubmit}>
              <input
                type="text"
                placeholder={`Ask ${selectedFamily.name} AI...`}
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                disabled={askMutation.isPending}
              />
              <button
                type="submit"
                className="button button-dark"
                disabled={askMutation.isPending || !quickInput.trim()}
                aria-label="Send quick question"
              >
                {askMutation.isPending ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
              </button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
