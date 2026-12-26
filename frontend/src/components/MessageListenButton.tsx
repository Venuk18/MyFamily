import { useEffect } from "react";
import { Loader2, Pause, Play, RefreshCw, RotateCcw, Square, Volume2 } from "lucide-react";
import { useTtsPlayerStore } from "../store/ttsPlayerStore";

type MessageListenButtonProps = {
  messageId: string;
  text: string;
};

export function MessageListenButton({ messageId, text }: MessageListenButtonProps) {
  const activeMessageId = useTtsPlayerStore((s) => s.activeMessageId);
  const status = useTtsPlayerStore((s) => s.status);
  const error = useTtsPlayerStore((s) => s.error);
  const playMessage = useTtsPlayerStore((s) => s.playMessage);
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

  return (
    <div className="msg-listen-wrap">
      {currentStatus === "loading" ? (
        <span className="msg-listen-pill" role="status" aria-live="polite">
          <Loader2 size={13} className="spin" />
          <span>Generating...</span>
        </span>
      ) : currentStatus === "playing" ? (
        <div className="msg-listen-controls">
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Pause audio"
            title="Pause"
            onClick={pause}
          >
            <Pause size={13} />
          </button>
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Stop audio"
            title="Stop"
            onClick={stop}
          >
            <Square size={12} />
          </button>
        </div>
      ) : currentStatus === "paused" ? (
        <div className="msg-listen-controls">
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Resume audio"
            title="Resume"
            onClick={() => void resume()}
          >
            <Play size={13} />
          </button>
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Stop audio"
            title="Stop"
            onClick={stop}
          >
            <Square size={12} />
          </button>
        </div>
      ) : currentStatus === "completed" ? (
        <button
          type="button"
          className="msg-listen-btn"
          aria-label="Replay message"
          title="Replay"
          onClick={() => void resume()}
        >
          <RotateCcw size={13} />
        </button>
      ) : currentStatus === "error" ? (
        <div className="msg-listen-error" role="alert">
          <span>{error ?? "Audio failed"}</span>
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Retry audio"
            title="Retry"
            onClick={() => void playMessage(messageId, text)}
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="msg-listen-btn"
          aria-label="Listen to message"
          title="Listen"
          onClick={() => void playMessage(messageId, text)}
        >
          <Volume2 size={14} />
        </button>
      )}
    </div>
  );
}
