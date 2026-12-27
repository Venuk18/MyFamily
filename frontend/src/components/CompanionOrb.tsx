import { motion, useReducedMotion } from "framer-motion";
import { Gamepad2, Mic, Sparkles, Volume2 } from "lucide-react";

export type CompanionState = "idle" | "listening" | "thinking" | "responding" | "hosting";

type CompanionOrbProps = {
  state: CompanionState;
  size?: "md" | "lg";
  label?: string;
  onClick?: () => void;
};

const STATE_CONFIG: Record<
  CompanionState,
  { badge: string; sublabel: string; ringClass: string }
> = {
  idle: {
    badge: "Companion Ready",
    sublabel: "Ask anything or launch an experience",
    ringClass: "orb-state-idle",
  },
  listening: {
    badge: "Listening...",
    sublabel: "Speak naturally — I'm capturing your voice",
    ringClass: "orb-state-listening",
  },
  thinking: {
    badge: "Thinking...",
    sublabel: "Checking family context & crafting ideas",
    ringClass: "orb-state-thinking",
  },
  responding: {
    badge: "Responding",
    sublabel: "Sharing grounded insights & proposals",
    ringClass: "orb-state-responding",
  },
  hosting: {
    badge: "Hosting Experience",
    sublabel: "Game, story, or activity ready for your group",
    ringClass: "orb-state-hosting",
  },
};

export function CompanionOrb({ state, size = "lg", label, onClick }: CompanionOrbProps) {
  const prefersReduced = useReducedMotion();
  const cfg = STATE_CONFIG[state];

  const coreAnimate = prefersReduced
    ? {}
    : state === "listening"
      ? { scale: [1, 1.09, 1], rotateY: [0, 8, -8, 0] }
      : state === "thinking"
        ? { scale: [0.97, 1.05, 0.97], rotate: [0, 180, 360] }
        : state === "responding"
          ? { scale: [1, 1.06, 1] }
          : state === "hosting"
            ? { y: [0, -6, 0], scale: [1, 1.05, 1] }
            : { y: [0, -4, 0], scale: [1, 1.02, 1] };

  const coreTransition = prefersReduced
    ? { duration: 0 }
    : state === "thinking"
      ? { duration: 3.2, repeat: Infinity, ease: "linear" as const }
      : state === "listening"
        ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" as const }
        : { duration: 3.6, repeat: Infinity, ease: "easeInOut" as const };

  return (
    <div className={`companion-orb-shell companion-orb-${size} ${cfg.ringClass}`}>
      <motion.button
        type="button"
        className="companion-orb-stage"
        aria-label={label ?? `MyFamily AI Companion (${cfg.badge})`}
        onClick={onClick}
        whileHover={prefersReduced ? undefined : { scale: 1.04, rotateX: 6, rotateY: -6 }}
        whileTap={prefersReduced ? undefined : { scale: 0.97 }}
        transition={{ type: "spring", stiffness: 260, damping: 20 }}
      >
        <span className="companion-orb-halo companion-orb-halo-outer" aria-hidden="true" />
        <span className="companion-orb-halo companion-orb-halo-inner" aria-hidden="true" />
        <motion.span
          className="companion-orb-core"
          animate={coreAnimate}
          transition={coreTransition}
          aria-hidden="true"
        >
          <span className="companion-orb-specular" />
          <span className="companion-face">
            <span className="companion-eye companion-eye-l" />
            <span className="companion-eye companion-eye-r" />
            <span className="companion-mouth" />
          </span>
          <span className="companion-orb-icon">
            {state === "listening" ? (
              <Mic size={size === "lg" ? 24 : 18} />
            ) : state === "hosting" ? (
              <Gamepad2 size={size === "lg" ? 24 : 18} />
            ) : state === "responding" ? (
              <Volume2 size={size === "lg" ? 24 : 18} />
            ) : (
              <Sparkles size={size === "lg" ? 24 : 18} />
            )}
          </span>
        </motion.span>
      </motion.button>

      <div className="companion-orb-meta">
        <span className="companion-state-pill" data-state={state}>
          <span className="companion-state-dot" aria-hidden="true" />
          {cfg.badge}
        </span>
        <span className="companion-state-sub">{cfg.sublabel}</span>
      </div>
    </div>
  );
}
