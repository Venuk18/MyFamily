import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Volume2 } from "lucide-react";
import { VoiceMicRecorder } from "../../components/VoiceMicRecorder";
import { createConversation, draftFamilyMessage, sendConversationMessage } from "../../lib/api";
import type { FamilyMember } from "../../lib/api";
import "./family-message-composer.css";

export function FamilyMessageComposer({ familyId, members, userId, initialInstruction = "", onClose }: {
  familyId: string;
  members: FamilyMember[];
  userId?: string;
  initialInstruction?: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [instruction, setInstruction] = useState(initialInstruction);
  const [recipient, setRecipient] = useState("");
  const [content, setContent] = useState("");
  const [language, setLanguage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState(false);
  const [sent, setSent] = useState(false);
  const available = members.filter((m) => m.user_id !== userId);

  async function prepare() {
    setBusy(true);
    setNotice("");
    try {
      const result = await draftFamilyMessage(familyId, instruction);
      if (result.clarification) {
        setNotice(result.clarification);
        setRecipient("");
        setContent("");
      } else {
        setRecipient(result.recipient_id ?? "");
        setContent(result.content);
        setReview(true);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not prepare the message.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!available.some((m) => m.user_id === recipient) || !content.trim()) return;
    setBusy(true);
    setNotice("");
    try {
      const conversation = await createConversation({ kind: "direct", family_id: familyId, participant_ids: [recipient] });
      await sendConversationMessage(conversation.id, { content: content.trim() });
      setSent(true);
      setNotice("Message sent.");
      void client.invalidateQueries({ queryKey: ["real-conversations"] });
      void client.invalidateQueries({ queryKey: ["real-messages", conversation.id] });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not send. Check your chats before retrying.");
    } finally {
      setBusy(false);
    }
  }

  function readAloud() {
    if (!("speechSynthesis" in window)) {
      setNotice("Read aloud is unavailable in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(content);
    if (language) speech.lang = language;
    window.speechSynthesis.speak(speech);
  }

  return (
    <section className="family-message-composer" aria-label="Message a family member">
      <h2>Message a family member</h2>
      {!review && !sent && <>
        <p>Speak or type in your language. For example, ask to tell Rajesh you will visit on Sunday.</p>
        <label>What would you like to say?
          <textarea value={instruction} maxLength={1000} onChange={(e) => setInstruction(e.target.value)} />
        </label>
        <VoiceMicRecorder disabled={busy} onTranscribed={(text, lang) => {
          setInstruction(text);
          setLanguage(lang ?? null);
        }} />
        <button type="button" className="button button-dark" disabled={busy || instruction.trim().length < 2} onClick={() => void prepare()}>
          Prepare message
        </button>
      </>}
      {review && !sent && <>
        <p>Check the person and message before sending.</p>
        <label>To
          <select value={recipient} onChange={(e) => setRecipient(e.target.value)}>
            <option value="">Choose a family member</option>
            {available.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
          </select>
        </label>
        <label>Message
          <textarea value={content} maxLength={4000} onChange={(e) => setContent(e.target.value)} />
        </label>
        <button type="button" onClick={readAloud}><Volume2 size={16} /> Read aloud</button>
        <button type="button" className="button button-dark" disabled={busy || !recipient || !content.trim()} onClick={() => void send()}>
          Send message
        </button>
        <button type="button" disabled={busy} onClick={() => { setReview(false); setNotice(""); }}>Change request</button>
      </>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={onClose}>Close</button>
    </section>
  );
}
