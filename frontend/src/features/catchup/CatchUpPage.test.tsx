import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { CatchUpPage } from "./CatchUpPage";

function renderCatchUp() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CatchUpPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CatchUpPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows loading state and then renders grounded summary with source references", async () => {
    let resolveFetch!: (value: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    vi.stubGlobal("fetch", vi.fn(() => pendingPromise));

    renderCatchUp();

    expect(screen.getByText(/Welcome back, Arjun!/i)).toBeInTheDocument();
    expect(await screen.findByText(/Analyzing Main Family Group with Sarvam AI/i)).toBeInTheDocument();

    resolveFetch(
      new Response(
        JSON.stringify({
          mode: "quick",
          conversation_id: "main-family",
          conversation_title: "Main Family Group",
          analyzed_message_count: 8,
          simulated_unread_count: 250,
          headline: "Sunday Jan 4 Gathering Confirmed",
          summary: "The family moved Dadi's birthday lunch to Sunday Jan 4 at 1:00 PM.",
          topics: [],
          decisions: [
            {
              text: "Sunday, January 4 at 1:00 PM at home.",
              source_message_ids: ["mf-5"],
            },
          ],
          upcoming_events: [],
          announcements: [],
          tasks_for_user: [],
          questions_for_user: [],
          model_used: "sarvam-105b-conversations",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByText("Sunday Jan 4 Gathering Confirmed")).toBeInTheDocument();
    });
    expect(screen.getByText(/Sunday, January 4 at 1:00 PM at home\./i)).toBeInTheDocument();
    expect(screen.getByText(/Rajesh \(Dad\):/i)).toBeInTheDocument();
  });

  it("shows an explicit error and retry button when Sarvam backend fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: "Sarvam AI timed out" }), {
          status: 504,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    renderCatchUp();

    await waitFor(() => {
      expect(screen.getByText(/Could not generate Catch-Up summary/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Sarvam AI timed out/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
  });

  it("navigates to chat and highlights message when clicking a source reference", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            mode: "quick",
            conversation_id: "main-family",
            conversation_title: "Main Family Group",
            analyzed_message_count: 8,
            headline: "Decision Confirmed",
            summary: "Sunday Jan 4 at 1 PM.",
            topics: [],
            decisions: [
              {
                text: "Sunday, January 4 at 1:00 PM at home.",
                source_message_ids: ["mf-5"],
              },
            ],
            upcoming_events: [],
            announcements: [],
            tasks_for_user: [],
            questions_for_user: [],
            model_used: "sarvam-105b-conversations",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    renderCatchUp();
    const refBtn = await screen.findByRole("button", { name: /Rajesh \(Dad\):/i });
    refBtn.click();

    const { useChatStore } = await import("../../store/chatStore");
    expect(useChatStore.getState().highlightedMessageId).toBe("mf-5");
  });
});
