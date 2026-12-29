import { useEffect } from "react";
import { Loader2, Pause, Play, RefreshCw, RotateCcw, Square, Volume2 } from "lucide-react";
import { useTtsPlayerStore } from "../store/ttsPlayerStore";
import type { PlaybackSpeed } from "../store/ttsPlayerStore";

type MessageListenButtonProps = {
  messageId: string;
  text: string;
  languageCode?: string;
  /** When provided and differs from original text language, backend translates FIRST then speaks in targetLanguage! */
  targetLanguage?: string;
  useArbitraryText?: boolean;
  label?: string;
  large?: boolean;
  onTranslatedPlay?: (translatedText: string, languageCode: string) => void;
};

const SPEEDS: PlaybackSpeed[] = [0.75, 1, 1.25];

export function MessageListenButton({
  messageId,
  text,
  languageCode,
  targetLanguage,
  useArbitraryText = false,
  label,
  large = false,
  onTranslatedPlay,
}: MessageListenButtonProps) {
  const activeMessageId = useTtsPlayerStore((s) => s.activeMessageId);
  const status = useTtsPlayerStore((s) => s.status);
  const error = useTtsPlayerStore((s) => s.error);
  const playbackSpeed = useTtsPlayerStore((s) => s.playbackSpeed);
  const lastAudioMode = useTtsPlayerStore((s) => s.lastAudioMode);
  const setPlaybackSpeed = useTtsPlayerStore((s) => s.setPlaybackSpeed);
  const playMessage = useTtsPlayerStore((s) => s.playMessage);
  const playText = useTtsPlayerStore((s) => s.playText);
  const pause = useTtsPlayerStore((s) => s.pause);
  const resume = useTtsPlayerStore((s) => s.resume);
  const stop = useTtsPlayerStore((s) => s.stop);

  const isActive = activeMessageId === messageId;
  const currentStatus = isActive ? status : "idle";

  useEffect(() => {
    return () => {
      if (useTtsPlayerStore.getState().activeMessageId === messageId) {
        useTtsPlayerStore.getState().stop();
      }
    };
  }, [messageId]);

  if (!text.trim()) return null;

  async function triggerPlay() {
    if (useArbitraryText) {
      await playText(messageId, text, languageCode);
    } else {
      const res = await playMessage(messageId, text, languageCode, targetLanguage);
      if (res?.translatedText && targetLanguage) {
        onTranslatedPlay?.(res.translatedText, targetLanguage);
      }
    }
  }

  function cycleSpeed() {
    const idx = SPEEDS.indexOf(playbackSpeed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setPlaybackSpeed(next);
  }

  return (
    <div className={`msg-listen-wrap ${large ? "is-large" : ""}`}>
      {currentStatus === "loading" ? (
        <span className="msg-listen-pill" role="status" aria-live="polite">
          <Loader2 size={13} className="spin" />
          <span>{targetLanguage ? "Translating & preparing..." : "Generating..."}</span>
        </span>
      ) : currentStatus === "playing" ? (
        <div className="msg-listen-controls" role="group" aria-label="Audio playback controls">
          <span className="msg-speaking-dot" aria-label="Speaking" title={lastAudioMode === "translated" ? "Speaking translated text" : "Speaking"} />
          <button
            type="button"
            className="msg-listen-btn is-playing"
            aria-label="Pause audio"
            title="Pause"
            onClick={pause}
          >
            <Pause size={large ? 16 : 13} />
          </button>
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Stop audio"
            title="Stop"
            onClick={stop}
          >
            <Square size={large ? 14 : 12} />
          </button>
          <button
            type="button"
            className="msg-speed-pill"
            aria-label={`Playback speed ${playbackSpeed}x. Click to change`}
            title="Change playback speed"
            onClick={cycleSpeed}
          >
            {playbackSpeed}x
          </button>
        </div>
      ) : currentStatus === "paused" ? (
        <div className="msg-listen-controls" role="group" aria-label="Audio paused controls">
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Resume audio"
            title="Resume"
            onClick={() => void resume()}
          >
            <Play size={large ? 16 : 13} />
          </button>
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Stop audio"
            title="Stop"
            onClick={stop}
          >
            <Square size={large ? 14 : 12} />
          </button>
          <button
            type="button"
            className="msg-speed-pill"
            aria-label={`Playback speed ${playbackSpeed}x. Click to change`}
            title="Change playback speed"
            onClick={cycleSpeed}
          >
            {playbackSpeed}x
          </button>
        </div>
      ) : currentStatus === "completed" ? (
        <div className="msg-listen-controls">
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Replay message"
            title="Replay"
            onClick={() => void resume()}
          >
            <RotateCcw size={large ? 16 : 13} />
            {label && <span>Replay</span>}
          </button>
          <button
            type="button"
            className="msg-speed-pill"
            aria-label={`Playback speed ${playbackSpeed}x. Click to change`}
            title="Change playback speed"
            onClick={cycleSpeed}
          >
            {playbackSpeed}x
          </button>
        </div>
      ) : currentStatus === "error" ? (
        <div className="msg-listen-error" role="alert">
          <span>{error ?? "Audio failed"}</span>
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Retry audio"
            title="Retry"
            onClick={() => void triggerPlay()}
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={`msg-listen-btn ${large ? "is-large-btn" : ""}`}
          aria-label={label || "Listen to message"}
          title={label || "Listen"}
          onClick={() => void triggerPlay()}
        >
          <Volume2 size={large ? 18 : 14} />
          {label && <span>{label}</span>}
        </button>
      )}
    </div>
  );
}
