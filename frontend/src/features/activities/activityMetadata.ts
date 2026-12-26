import type { ActivityRecord } from "../../lib/api";

export type DiscoveryCategory =
  | "all"
  | "quick_games"
  | "bonding_games"
  | "group_challenges"
  | "creative_activities"
  | "social_experiences"
  | "memory_activities";

export const DISCOVERY_CATEGORIES: { id: DiscoveryCategory; label: string }[] = [
  { id: "all", label: "All Activities" },
  { id: "quick_games", label: "Quick Games" },
  { id: "bonding_games", label: "Bonding Games" },
  { id: "group_challenges", label: "Group Challenges" },
  { id: "creative_activities", label: "Creative Activities" },
  { id: "social_experiences", label: "Social Experiences" },
  { id: "memory_activities", label: "Memory Activities" },
];

export type ParsedActivityMetadata = {
  summary: string;
  duration?: string;
  participantTarget?: string;
  difficulty?: string;
  mode?: string;
  materials: string[];
  instructions: string[];
  rules: string[];
  reason?: string;
};

export function parseActivityDescription(description?: string | null): ParsedActivityMetadata {
  if (!description || !description.trim()) {
    return { summary: "", materials: [], instructions: [], rules: [] };
  }

  const blocks = description.trim().split(/\n{2,}/);
  const summaryParts: string[] = [];
  const materials: string[] = [];
  const instructions: string[] = [];
  const rules: string[] = [];
  let duration: string | undefined;
  let participantTarget: string | undefined;
  let difficulty: string | undefined;
  let mode: string | undefined;
  let reason: string | undefined;

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    if (
      trimmed.startsWith("Duration:") ||
      trimmed.includes(" | Difficulty:") ||
      trimmed.includes(" | Mode:")
    ) {
      for (const seg of trimmed.split("|").map((s) => s.trim())) {
        if (seg.startsWith("Duration:")) duration = seg.replace("Duration:", "").trim();
        else if (seg.startsWith("Participants:")) participantTarget = seg.replace("Participants:", "").trim();
        else if (seg.startsWith("Difficulty:")) difficulty = seg.replace("Difficulty:", "").trim();
        else if (seg.startsWith("Mode:")) mode = seg.replace("Mode:", "").trim();
      }
      continue;
    }

    if (trimmed.startsWith("Materials:")) {
      const items = trimmed
        .replace("Materials:", "")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
      materials.push(...items);
      continue;
    }

    if (trimmed.startsWith("Instructions:")) {
      const lines = trimmed
        .replace("Instructions:", "")
        .split("\n")
        .map((l) => l.replace(/^\d+\.\s*/, "").trim())
        .filter(Boolean);
      instructions.push(...lines);
      continue;
    }

    if (trimmed.startsWith("Rules:")) {
      const lines = trimmed
        .replace("Rules:", "")
        .split("\n")
        .map((l) => l.replace(/^[-*]\s*/, "").trim())
        .filter(Boolean);
      rules.push(...lines);
      continue;
    }

    if (trimmed.startsWith("Why this suits your group:")) {
      reason = trimmed.replace("Why this suits your group:", "").trim();
      continue;
    }

    summaryParts.push(trimmed);
  }

  return {
    summary: summaryParts.join("\n\n"),
    duration,
    participantTarget,
    difficulty,
    mode,
    materials,
    instructions,
    rules,
    reason,
  };
}

export function matchesDiscoveryCategory(act: ActivityRecord, filter: DiscoveryCategory): boolean {
  if (filter === "all") return true;
  const hay = `${act.title} ${act.description} ${act.category}`.toLowerCase();
  switch (filter) {
    case "quick_games":
      return /quick|trivia|10 min|15 min|20 min|two truths|relay|icebreaker/.test(hay);
    case "bonding_games":
      return /bonding|who knows|story|connect|together|family edition/.test(hay);
    case "group_challenges":
      return /challenge|guess|contest|team|quiz/.test(hay);
    case "creative_activities":
      return /creative|sketch|draw|photo|cook|craft|write|build/.test(hay);
    case "social_experiences":
      return (
        ["dinner", "birthday", "outing", "trip", "celebration", "picnic"].includes(act.category) ||
        /dinner|lunch|outing|trip|picnic|party|celebrat/.test(hay)
      );
    case "memory_activities":
      return /memory|memories|album|throwback|slideshow|remember|year/.test(hay);
  }
}
