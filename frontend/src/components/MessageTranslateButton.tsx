import { useState } from "react";
import { EyeOff, Languages, Loader2, RefreshCw } from "lucide-react";
import { SUPPORTED_LANGUAGES, translateMessage } from "../lib/api";
import type { TranslateMessageResult } from "../lib/api";

type MessageTranslateControlProps = {
  messageId: string;
  targetLanguage: string;
  onResult?: (result: TranslateMessageResult | null) => void;
};

export function MessageTranslateControl({
  messageId,
  targetLanguage,
}: MessageTranslateControlProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "translated" | "error">("idle");
  const [translation, setTranslation] = useState<TranslateMessageResult | null>(null);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetLabel =
    SUPPORTED_LANGUAGES.find((l) => l.code === targetLanguage)?.label ?? targetLanguage;

  async function handleTranslate() {
    if (translation && translation.target_language === targetLanguage) {
      setVisible(true);
      setStatus("translated");
      return;
    }

    setStatus("loading");
    setError(null);
    try {
      const result = await translateMessage(messageId, targetLanguage);
      setTranslation(result);
      setVisible(true);
      setStatus("translated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed.");
      setStatus("error");
    }
  }

  function handleHide() {
    setVisible(false);
    setStatus("idle");
  }

  return (
    <div className="msg-translate-root">
      <div className="msg-translate-trigger">
        {status === "loading" ? (
          <span className="msg-listen-pill" role="status" aria-live="polite">
            <Loader2 size={12} className="spin" />
            <span>Translating...</span>
          </span>
        ) : visible && translation ? (
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Hide translation"
            onClick={handleHide}
          >
            <EyeOff size={12} /> Hide translation
          </button>
        ) : status === "error" ? (
          <div className="msg-listen-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="msg-listen-btn"
              aria-label="Retry translation"
              onClick={() => void handleTranslate()}
            >
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="msg-listen-btn"
            aria-label="Translate message"
            title={`Translate to ${targetLabel}`}
            onClick={() => void handleTranslate()}
          >
            <Languages size={13} /> Translate
          </button>
        )}
      </div>

      {visible && translation && (
        <div className="msg-translate-box" aria-label="Translated message">
          <div className="msg-translate-header">
            Translated ({translation.original_language} → {targetLabel})
          </div>
          <p className="msg-translate-text">{translation.translated_text}</p>
        </div>
      )}
    </div>
  );
}
