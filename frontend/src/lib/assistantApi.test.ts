import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getExperiencePreferences,
  getProactiveSuggestion,
  sendProactiveFeedback,
  updateExperiencePreferences,
} from "./api";

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "test-token" } } }),
    },
  },
}));

describe("Phase 4D assistant preference & proactive API client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls preferences and proactive endpoints with expected payloads", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ family_id: "fam-1", proactive_enabled: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await getExperiencePreferences("fam-1");
    expect(fetchMock.mock.calls[0][0]).toContain("/api/v1/assistant/preferences?family_id=fam-1");

    await updateExperiencePreferences({ family_id: "fam-1", proactive_enabled: true });
    expect(fetchMock.mock.calls[1][1]).toEqual(
      expect.objectContaining({ method: "PUT" }),
    );

    await getProactiveSuggestion("fam-1", "Asia/Kolkata");
    expect(fetchMock.mock.calls[2][0]).toContain("/api/v1/assistant/proactive?family_id=fam-1&timezone=Asia%2FKolkata");

    await sendProactiveFeedback({
      family_id: "fam-1",
      suggestion_key: "activity:bonding:2026-12-26",
      experience_type: "activity",
      title: "Plan a bonding activity",
      action: "dismissed",
    });
    expect(fetchMock.mock.calls[3][1]).toEqual(
      expect.objectContaining({ method: "POST" }),
    );
  });
});
