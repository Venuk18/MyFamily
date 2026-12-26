import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Disc3, Sparkles } from "lucide-react";

const WHEEL_SEGMENTS = [
  { label: "Story Twist", prompt: "Share a 1-sentence funny memory from this year!", color: "#6d8167" },
  { label: "Hot Take", prompt: "Name the best comfort food for a rainy evening.", color: "#c8795e" },
  { label: "Compliment", prompt: "Give a shoutout to someone in the group!", color: "#8ba182" },
  { label: "Quick Dare", prompt: "Send a voice note humming your favorite tune.", color: "#d59a6a" },
  { label: "Prediction", prompt: "Who in the group is most likely to plan the next trip?", color: "#586a55" },
  { label: "Wildcard", prompt: "Pick a theme for this weekend's hangout!", color: "#b66b52" },
];

type SpinWheel3DRoomProps = {
  mode: "solo" | "multiplayer";
  promptOverride?: string;
  onSpinResult?: (segmentLabel: string) => void;
  onClose?: () => void;
};

export function SpinWheel3DRoom({ mode, promptOverride, onSpinResult, onClose }: SpinWheel3DRoomProps) {
  const prefersReduced = useReducedMotion();
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  function handleSpin() {
    if (spinning) return;
    const nextIdx = Math.floor(Math.random() * WHEEL_SEGMENTS.length);
    const sliceAngle = 360 / WHEEL_SEGMENTS.length;
    const extraSpins = 360 * 4;
    const targetAngle = rotation + extraSpins + (360 - nextIdx * sliceAngle);
    setSpinning(true);
    setRotation(targetAngle);
    window.setTimeout(() => {
      setSpinning(false);
      setSelectedIdx(nextIdx);
      onSpinResult?.(WHEEL_SEGMENTS[nextIdx].label);
    }, prefersReduced ? 50 : 1200);
  }

  const activeSegment = selectedIdx !== null ? WHEEL_SEGMENTS[selectedIdx] : null;

  return (
    <section className="panel form-panel spin-room-panel" aria-label="3D Spin Wheel Challenge Room">
      <div className="panel-heading">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Disc3 size={18} aria-hidden="true" />
          <div>
            <h3>3D Mystery Spin Wheel</h3>
            <span className="muted-copy" style={{ fontSize: 12 }}>
              {mode === "solo" ? "Instant 3D Spin & Challenge" : "Spin to spotlight this round's challenge"}
            </span>
          </div>
        </div>
        {onClose && (
          <button type="button" className="button button-outline" onClick={onClose}>
            Close
          </button>
        )}
      </div>

      <div className="spin-stage-layout">
        <div className="spin-wheel-wrapper">
          <div className="spin-wheel-pointer" aria-hidden="true">▼</div>
          <motion.div
            className="spin-wheel-disc"
            animate={prefersReduced ? undefined : { rotate: rotation }}
            transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background:
                "conic-gradient(#6d8167 0deg 60deg, #c8795e 60deg 120deg, #8ba182 120deg 180deg, #d59a6a 180deg 240deg, #586a55 240deg 300deg, #b66b52 300deg 360deg)",
            }}
          >
            <div className="spin-wheel-hub">
              <Sparkles size={18} aria-hidden="true" />
            </div>
          </motion.div>
        </div>

        <div className="spin-controls-col">
          <div className="spin-legend">
            {WHEEL_SEGMENTS.map((seg, i) => (
              <span
                key={seg.label}
                className={`role-badge ${selectedIdx === i ? "role-admin" : "role-member"}`}
              >
                {seg.label}
              </span>
            ))}
          </div>

          <button
            type="button"
            className="button button-dark"
            disabled={spinning}
            onClick={handleSpin}
            style={{ marginTop: 10 }}
          >
            <Disc3 size={15} className={spinning ? "spin" : ""} aria-hidden="true" />
            {spinning ? "Spinning..." : "Spin the 3D Wheel"}
          </button>

          {(activeSegment || promptOverride) && (
            <motion.div
              className="game-reveal-box"
              initial={prefersReduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              style={{ marginTop: 12 }}
            >
              <strong>{activeSegment ? activeSegment.label : "Round Prompt"}</strong>
              <p style={{ margin: "4px 0 0", fontSize: 13 }}>
                {activeSegment ? activeSegment.prompt : promptOverride}
              </p>
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}
