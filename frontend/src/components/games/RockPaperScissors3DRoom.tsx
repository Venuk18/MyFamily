import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Hand, RefreshCw, Scissors, Sparkles, Swords } from "lucide-react";
import { GameScene3D } from "./GameScene3D";

type MoveIndex = 0 | 1 | 2;

const MOVES: { index: MoveIndex; name: string; emoji: string; beats: string; colorClass: string }[] = [
  { index: 0, name: "Rock", emoji: "🪨", beats: "Crushes Scissors", colorClass: "rps-rock" },
  { index: 1, name: "Paper", emoji: "📄", beats: "Wraps Rock", colorClass: "rps-paper" },
  { index: 2, name: "Scissors", emoji: "✂️", beats: "Cuts Paper", colorClass: "rps-scissors" },
];

export function resolveRpsWinner(a: number, b: number): "a" | "b" | "tie" {
  if (a === b) return "tie";
  if ((a === 0 && b === 2) || (a === 1 && b === 0) || (a === 2 && b === 1)) return "a";
  return "b";
}

type MultiplayerProps = {
  mode: "multiplayer";
  selectedIndex: number | null | undefined;
  disabled: boolean;
  roundPhase: string;
  revealStartedAt?: string | null;
  roundAnswers: { user_id: string; full_name: string; selected_option_index?: number | null }[];
  currentUserId?: string;
  onPickMove: (idx: MoveIndex) => void;
};

type SoloProps = {
  mode: "solo";
  onClose?: () => void;
};

export function RockPaperScissors3DRoom(props: MultiplayerProps | SoloProps) {
  const prefersReduced = useReducedMotion();
  const [soloPlayerMove, setSoloPlayerMove] = useState<MoveIndex | null>(null);
  const [soloAiMove, setSoloAiMove] = useState<MoveIndex | null>(null);
  const [soloScore, setSoloScore] = useState({ player: 0, ai: 0, ties: 0 });
  const [countdown, setCountdown] = useState<number | null>(null);
  const countdownEnd = useRef(0);
  const [revealCountdown, setRevealCountdown] = useState(0);
  const revealPhase = props.mode === "multiplayer" ? props.roundPhase : null;
  const revealTime = props.mode === "multiplayer" ? props.revealStartedAt : null;
  useEffect(() => {
    if (revealPhase !== "reveal" || !revealTime || prefersReduced) {
      setRevealCountdown(0);
      return;
    }
    const update = () => setRevealCountdown(Math.max(0, Math.ceil((Date.parse(revealTime) + 3000 - Date.now()) / 1000)) || 0);
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [revealPhase, revealTime, prefersReduced]);
  useEffect(() => {
    if (countdown === null) return;
    const timer = window.setInterval(() => {
      const remaining = Math.ceil((countdownEnd.current - Date.now()) / 1000);
      setCountdown(remaining > 0 ? remaining : null);
    }, 100);
    return () => window.clearInterval(timer);
  }, [countdown]);

  function playSolo(idx: MoveIndex) {
    if (countdown !== null) return;
    const aiIdx = Math.floor(Math.random() * 3) as MoveIndex;
    setSoloPlayerMove(idx);
    setSoloAiMove(aiIdx);
    if (!prefersReduced) {
      countdownEnd.current = Date.now() + 3000;
      setCountdown(3);
    }
    const outcome = resolveRpsWinner(idx, aiIdx);
    setSoloScore((prev) => ({
      player: prev.player + (outcome === "a" ? 1 : 0),
      ai: prev.ai + (outcome === "b" ? 1 : 0),
      ties: prev.ties + (outcome === "tie" ? 1 : 0),
    }));
  }

  if (props.mode === "solo") {
    const outcome =
      soloPlayerMove !== null && soloAiMove !== null
        ? resolveRpsWinner(soloPlayerMove, soloAiMove)
        : null;

    return (
      <section className="panel form-panel rps-arena-panel" aria-label="3D Rock Paper Scissors Arena">
        <div className="panel-heading">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Swords size={18} aria-hidden="true" />
            <div>
              <h3>3D Rock-Paper-Scissors Arena</h3>
              <span className="muted-copy" style={{ fontSize: 12 }}>
                Quick Solo Match vs MyFamily AI Companion
              </span>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span className="role-badge role-admin">You {soloScore.player}</span>
            <span className="role-badge role-member">AI {soloScore.ai}</span>
            {props.onClose && (
              <button type="button" className="button button-outline" onClick={props.onClose}>
                Close
              </button>
            )}
          </div>
        </div>

        <GameScene3D kind="hands" leftMove={soloPlayerMove} rightMove={countdown === null ? soloAiMove : null} />
        {countdown !== null && <p role="status" className="game-countdown">Clash in {countdown}</p>}
        <div className="rps-cards-3d">
          {MOVES.map((m) => {
            const selected = soloPlayerMove === m.index;
            return (
              <motion.button
                key={m.index}
                type="button"
                aria-label={`${m.name} (${m.beats})`}
                className={`rps-card-3d ${m.colorClass} ${selected ? "rps-card-selected" : ""}`}
                onClick={() => playSolo(m.index)}
                disabled={countdown !== null}
                whileHover={prefersReduced ? undefined : { scale: 1.05, rotateY: -6, rotateX: 5 }}
                whileTap={prefersReduced ? undefined : { scale: 0.95 }}
                transition={{ type: "spring", stiffness: 280, damping: 18 }}
              >
                <span className="game-move-icon" aria-hidden="true">{m.index === 0 ? <span style={{ fontSize: 30 }}>✊</span> : m.index === 1 ? <Hand size={32} /> : <Scissors size={32} />}</span>
                <strong>{m.name}</strong>
                <span>{m.beats}</span>
              </motion.button>
            );
          })}
        </div>

        {countdown === null && outcome && soloPlayerMove !== null && soloAiMove !== null && (
          <motion.div
            key={`${soloPlayerMove}-${soloAiMove}-${soloScore.player}-${soloScore.ai}-${soloScore.ties}`}
            className="rps-showdown-banner"
            initial={prefersReduced ? false : { opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.25 }}
          >
            <div className="rps-versus-row">
              <span>You: {MOVES[soloPlayerMove].emoji} {MOVES[soloPlayerMove].name}</span>
              <strong>VS</strong>
              <span>AI: {MOVES[soloAiMove].emoji} {MOVES[soloAiMove].name}</span>
            </div>
            <p style={{ margin: "6px 0 0", fontWeight: 700 }}>
              {outcome === "a" ? "You win this clash!" : outcome === "b" ? "AI Companion wins this clash!" : "It's a tie — clash again!"}
            </p>
            <button
              type="button"
              className="button button-outline"
              style={{ marginTop: 8 }}
              onClick={() => {
                setSoloPlayerMove(null);
                setSoloAiMove(null);
              }}
            >
              <RefreshCw size={13} aria-hidden="true" /> Reset Hand
            </button>
          </motion.div>
        )}
      </section>
    );
  }

  // Multiplayer Mode backed by real game_sessions
  return (
    <div className="rps-multiplayer-wrap">
      <GameScene3D kind="hands" leftMove={props.selectedIndex}
        rightMove={props.roundPhase === "reveal" && !revealCountdown ? props.roundAnswers.find((a) => a.user_id !== props.currentUserId && a.selected_option_index != null)?.selected_option_index : null} />
      {revealCountdown > 0 && <p role="status" className="game-countdown">Clash in {revealCountdown}</p>}
      <div className="rps-cards-3d">
        {MOVES.map((m) => {
          const isSelected = props.selectedIndex === m.index;
          return (
            <motion.button
              key={m.index}
              type="button"
              aria-label={`${m.name} (${m.beats})`}
              className={`rps-card-3d ${m.colorClass} ${isSelected ? "rps-card-selected" : ""}`}
              disabled={props.disabled}
              onClick={() => props.onPickMove(m.index)}
              whileHover={prefersReduced || props.disabled ? undefined : { scale: 1.05, rotateY: -6, rotateX: 5 }}
              whileTap={prefersReduced || props.disabled ? undefined : { scale: 0.95 }}
              transition={{ type: "spring", stiffness: 280, damping: 18 }}
            >
              <span className="game-move-icon" aria-hidden="true">{m.index === 0 ? <span style={{ fontSize: 30 }}>✊</span> : m.index === 1 ? <Hand size={32} /> : <Scissors size={32} />}</span>
              <strong>{m.name}</strong>
              <span>{m.beats}</span>
              {isSelected && (
                <span className="role-badge role-admin" style={{ marginTop: 4 }}>
                  <Check size={11} aria-hidden="true" /> Locked
                </span>
              )}
            </motion.button>
          );
        })}
      </div>

      {props.roundPhase === "reveal" && !revealCountdown && props.roundAnswers.length >= 2 && (
        <motion.div
          className="rps-showdown-banner"
          initial={prefersReduced ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "center" }}>
            <Sparkles size={14} aria-hidden="true" />
            <strong>3D Showdown Reveal</strong>
          </div>
          <div className="rps-versus-row" style={{ marginTop: 8 }}>
            {props.roundAnswers.map((ans) => {
              const mv = MOVES[ans.selected_option_index ?? 0] ?? MOVES[0];
              return (
                <span key={ans.user_id} className="role-badge role-member">
                  {ans.full_name}: {mv.emoji} {mv.name}
                </span>
              );
            })}
          </div>
        </motion.div>
      )}
    </div>
  );
}
