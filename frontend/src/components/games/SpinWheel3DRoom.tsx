import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Disc3, Sparkles } from "lucide-react";
import { GameScene3D } from "./GameScene3D";

const SEGMENTS = [
  { label: "Story", prompt: "Share a funny memory from this year." },
  { label: "Hot take", prompt: "Name the best comfort food for a rainy evening." },
  { label: "Thanks", prompt: "Give a shoutout to someone in the group." },
  { label: "Dare", prompt: "Share a voice note describing your favorite song." },
  { label: "Predict", prompt: "Who is most likely to plan the next trip?" },
  { label: "Wildcard", prompt: "Pick a theme for this weekend's hangout." },
];

type Props = {
  mode: "solo" | "multiplayer";
  wheelIndex?: number | null;
  wheelSpunAt?: string | null;
  canSpin?: boolean;
  busy?: boolean;
  error?: string | null;
  onRequestSpin?: () => void;
  onSpinResult?: (segmentLabel: string) => void;
  onClose?: () => void;
};

export function SpinWheel3DRoom({ mode, wheelIndex, wheelSpunAt, canSpin = true, busy = false, error, onRequestSpin, onSpinResult, onClose }: Props) {
  const reduced = useReducedMotion();
  const [soloIndex, setSoloIndex] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const audio = useRef<AudioContext | null>(null);
  const [sound, setSound] = useState(false);
  const [spinKey, setSpinKey] = useState(0);
  const index = mode === "solo" ? soloIndex : wheelIndex ?? null;
  const [waitingForReveal, setWaitingForReveal] = useState(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); }, []);
  useEffect(() => {
    const ctx = audio.current;
    if (!sound || index === null || !ctx || ctx.state !== "running") return;
    const start = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    const delay = reduced ? 0 : mode === "multiplayer" && wheelSpunAt
      ? Math.max(0, 2.6 - (Date.now() - Date.parse(wheelSpunAt)) / 1000) : 2.6;
    const voices: OscillatorNode[] = [];
    notes.forEach((frequency, i) => {
      const oscillator = ctx.createOscillator();
      voices.push(oscillator);
      const gain = ctx.createGain();
      const at = start + (Number.isFinite(delay) ? delay : 0) + i * .10;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(.055, at + .02);
      gain.gain.exponentialRampToValueAtTime(.001, at + .19);
      oscillator.connect(gain); gain.connect(ctx.destination);
      oscillator.start(at); oscillator.stop(at + .2);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
    return () => voices.forEach(voice => { try { voice.stop(); } catch { /* already stopped */ } });
  }, [sound, index, mode, wheelSpunAt, reduced, spinKey]);
  function toggleSound() {
    if (sound) { setSound(false); return; }
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().then(() => setSound(true)).catch(() => setSound(false));
    } catch { setSound(false); }
  }
  useEffect(() => {
    if (mode !== "multiplayer" || index === null) return;
    const start = wheelSpunAt ? Date.parse(wheelSpunAt) : Date.now();
    const remaining = reduced ? 0 : Math.max(0, 2600 - (Date.now() - (Number.isFinite(start) ? start : Date.now())));
    setWaitingForReveal(remaining > 0);
    const revealTimer = window.setTimeout(() => setWaitingForReveal(false), remaining);
    return () => window.clearTimeout(revealTimer);
  }, [mode, index, wheelSpunAt, reduced]);

  function spin() {
    if (spinning || busy) return;
    if (mode === "multiplayer") {
      onRequestSpin?.();
      return;
    }
    const next = Math.floor(Math.random() * SEGMENTS.length);
    // Include a new scene key when the same segment is selected again.
    setSoloIndex(next);
    setSpinning(true);
    timer.current = window.setTimeout(() => {
      setSpinning(false);
      onSpinResult?.(SEGMENTS[next].label);
    }, reduced ? 50 : 2600);
  }
  function handleSpin() {
    if (mode === "solo") setSpinKey((k) => k + 1);
    spin();
  }
  return (
    <section className="panel form-panel spin-room-panel" aria-label="3D Spin Wheel Challenge Room">
      <div className="panel-heading">
        <div><h3>3D Mystery Spin Wheel</h3><span className="muted-copy">
          {mode === "solo" ? "Solo challenge" : "One shared spin per round"}
        </span></div>
        {onClose && <button type="button" className="button button-outline" onClick={onClose}>Close</button>}
      </div>
      <GameScene3D key={spinKey} kind="wheel" wheelIndex={index} wheelSpunAt={wheelSpunAt} />
      <div className="game-wheel-controls">
        <label className="game-sound-toggle"><input type="checkbox" checked={sound} onChange={toggleSound} /> Sound effects</label>
        {(mode === "solo" || index === null) && canSpin && (
          <button type="button" className="button button-dark" disabled={spinning || busy || (mode === "multiplayer" && !onRequestSpin)} onClick={handleSpin}>
            <Disc3 size={16} /> {spinning || busy ? "Spinning..." : "Spin the 3D Wheel"}
          </button>
        )}
        {mode === "multiplayer" && index === null && !canSpin && <p>Waiting for the host to spin.</p>}
        {error && <p role="alert">{error}</p>}
        {index !== null && !spinning && !waitingForReveal && (
          <div className="game-reveal-box" role="status">
            <strong><Sparkles size={15} /> {SEGMENTS[index]?.label}</strong>
            <p>{SEGMENTS[index]?.prompt}</p>
          </div>
        )}
      </div>
    </section>
  );
}
