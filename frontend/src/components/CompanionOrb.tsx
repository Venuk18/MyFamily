import { motion, useReducedMotion } from "framer-motion";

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
    sublabel: "I can just speak and get help instantly",
    ringClass: "orb-state-idle",
  },
  listening: {
    badge: "Listening...",
    sublabel: "Speak naturally — capturing your voice",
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
      ? { scale: [1, 1.07, 1], rotate: [0, 12, -12, 0] }
      : state === "thinking"
        ? { scale: [0.98, 1.04, 0.98], rotate: [0, 360] }
        : state === "responding"
          ? { scale: [1, 1.05, 1] }
          : state === "hosting"
            ? { y: [0, -5, 0], scale: [1, 1.04, 1] }
            : { y: [0, -3, 0], scale: [1, 1.02, 1] };

  const coreTransition = prefersReduced
    ? { duration: 0 }
    : state === "thinking"
      ? { duration: 4, repeat: Infinity, ease: "linear" as const }
      : state === "listening"
        ? { duration: 1.2, repeat: Infinity, ease: "easeInOut" as const }
        : { duration: 4, repeat: Infinity, ease: "easeInOut" as const };

  return (
    <div className={`companion-orb-shell companion-orb-${size} ${cfg.ringClass}`}>
      <motion.button
        type="button"
        className="companion-orb-stage eclipse-orb-stage"
        aria-label={label ?? `MyFamily AI Companion (${cfg.badge})`}
        onClick={onClick}
        whileHover={prefersReduced ? undefined : { scale: 1.04 }}
        whileTap={prefersReduced ? undefined : { scale: 0.96 }}
        transition={{ type: "spring", stiffness: 260, damping: 20 }}
      >
        <span className="eclipse-ambient-glow" aria-hidden="true" />
        <motion.span
          className="eclipse-orb-sphere"
          animate={coreAnimate}
          transition={coreTransition}
          aria-hidden="true"
        >
          <span className="eclipse-rim-warm" />
          <span className="eclipse-rim-cool" />
          <span className="eclipse-obsidian-core" />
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
