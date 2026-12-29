import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, MapPin, Plus, Vote } from "lucide-react";
import { createActivityPoll, listActivityPolls, voteActivityPoll } from "../../lib/api";

export function ActivityPollPanel({ activityId, closed }: { activityId: string; closed: boolean }) {
  const client = useQueryClient();
  const key = ["activity-polls", activityId];
  const polls = useQuery({
    queryKey: key, queryFn: () => listActivityPolls(activityId),
    refetchInterval: closed ? false : 15000, refetchOnWindowFocus: true,
  });
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<"date" | "location">("date");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const create = useMutation({
    mutationFn: () => createActivityPoll(activityId, { kind, question, options: options.filter(v => v.trim()) }),
    onSuccess: () => {
      setCreating(false); setQuestion(""); setOptions(["", ""]);
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const vote = useMutation({
    mutationFn: ({ id, index }: { id: string; index: number }) => voteActivityPoll(activityId, id, index),
    onSuccess: data => client.setQueryData(key, data),
  });
  const error = create.error || vote.error || polls.error;
  return <section className="activity-polls">
    <div className="activity-polls-heading">
      <h4><Vote size={18} aria-hidden="true" /> Family polls</h4>
      {!closed && <button type="button" className="button button-outline" onClick={() => setCreating(!creating)}>
        <Plus size={15} /> {creating ? "Cancel" : "New poll"}
      </button>}
    </div>
    {error && <p role="alert" className="status-banner status-error">{error instanceof Error ? error.message : "Poll unavailable."}</p>}
    {creating && <form className="activity-poll-form" onSubmit={e => { e.preventDefault(); create.mutate(); }}>
      <label>Poll type
        <select value={kind} onChange={e => { setKind(e.target.value as "date" | "location"); setOptions(["", ""]); }}>
          <option value="date">Choose a date</option><option value="location">Choose a location</option>
        </select>
      </label>
      <label>Question<input required maxLength={160} value={question} onChange={e => setQuestion(e.target.value)} placeholder="When should we meet?" /></label>
      {options.map((option, i) => <label key={i}>Option {i + 1}
        <input required={i < 2} type={kind === "date" ? "date" : "text"} maxLength={120}
          value={option} onChange={e => setOptions(prev => prev.map((v, j) => i === j ? e.target.value : v))} />
      </label>)}
      <div className="form-actions">
        {options.length < 6 && <button type="button" className="button button-outline" onClick={() => setOptions([...options, ""])}>Add option</button>}
        <button className="button button-primary" disabled={create.isPending || !question.trim() || options.filter(v => v.trim()).length < 2}>Create poll</button>
      </div>
    </form>}
    {polls.data?.length === 0 && !creating && <p className="muted-copy">Let the family vote on a date or location.</p>}
    {polls.data?.map(poll => {
      const total = poll.counts.reduce((a, b) => a + b, 0);
      const Icon = poll.kind === "date" ? CalendarDays : MapPin;
      return <div className="activity-poll" key={poll.id}>
        <strong><Icon size={16} aria-hidden="true" /> {poll.question}</strong>
        {poll.options.map((option, index) => <button type="button" key={index}
          className={`activity-poll-option ${poll.my_vote === index ? "selected" : ""}`}
          aria-pressed={poll.my_vote === index} disabled={closed || vote.isPending}
          onClick={() => vote.mutate({ id: poll.id, index })}>
          <span className="activity-poll-bar" style={{ width: `${total ? poll.counts[index] / total * 100 : 0}%` }} />
          <span>{option}</span><span>{poll.counts[index]} votes</span>
        </button>)}
        <small>{total} {total === 1 ? "vote" : "votes"}{poll.my_vote != null ? " · You can change your vote" : ""}</small>
      </div>;
    })}
  </section>;
}
