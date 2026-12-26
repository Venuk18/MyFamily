import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { useUiStore } from "../uiStore";
import { FamilyAssistantPage } from "./FamilyAssistantPage";

const listFamiliesMock = vi.fn();
const askFamilyAssistantMock = vi.fn();
const createFamilyActivityMock = vi.fn();

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    askFamilyAssistant: (...args: unknown[]) => askFamilyAssistantMock(...args),
    createFamilyActivity: (...args: unknown[]) => createFamilyActivityMock(...args),
  };
});

function renderAssistant() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <FamilyAssistantPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("FamilyAssistantPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useUiStore.getState().setActiveFamilyId(null);
    listFamiliesMock.mockReset();
    askFamilyAssistantMock.mockReset();
    listFamiliesMock.mockResolvedValue([
      { id: "fam-1", name: "The Sharmas", kind: "family", created_by: "u1", role: "owner", member_count: 6 },
      { id: "fam-2", name: "College Friends", kind: "friends", created_by: "u2", role: "member", member_count: 6 },
    ]);
  });

  it("renders title, populates suggested question, shows loading, answer, and source references", async () => {
    let resolveAsk!: (val: unknown) => void;
    askFamilyAssistantMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAsk = resolve;
        }),
    );

    renderAssistant();

    expect(await screen.findByRole("heading", { name: /Family AI Assistant/i })).toBeInTheDocument();

    const chip = screen.getByRole("button", { name: "What are our latest family plans?" });
    fireEvent.click(chip);

    const input = screen.getByLabelText(/Ask a question about your family/i) as HTMLInputElement;
    expect(input.value).toBe("What are our latest family plans?");

    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));
    expect(await screen.findByText(/Searching The Sharmas conversations/i)).toBeInTheDocument();

    resolveAsk({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "What are our latest family plans?",
      reply: "Sunday lunch is at 1:00 PM at home.",
      found_in_family_data: true,
      source_message_ids: ["m1"],
      sources: [
        {
          message_id: "m1",
          conversation_id: "conv-1",
          conversation_title: "Main Family",
          sender_name: "Rajesh Sharma",
          timestamp: "2026-12-25T10:00:00Z",
          snippet: "Sunday lunch is at 1:00 PM",
        },
      ],
      model_used: "sarvam-105b-conversations",
    });

    expect(await screen.findByText("Sunday lunch is at 1:00 PM at home.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rajesh Sharma \(Main Family\)/i })).toBeInTheDocument();
  });

  it("shows error with retry and switches family context", async () => {
    askFamilyAssistantMock
      .mockRejectedValueOnce(new Error("Sarvam AI timed out"))
      .mockResolvedValueOnce({
        family_id: "fam-2",
        family_name: "College Friends",
        question: "Any trip plans?",
        reply: "Coorg trip next month.",
        found_in_family_data: true,
        source_message_ids: [],
        sources: [],
        model_used: "sarvam-105b-conversations",
      });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    const input = screen.getByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "What did we discuss yesterday?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Sarvam AI timed out/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();

    // Switch family to fam-2
    const select = screen.getByLabelText(/Select family/i);
    fireEvent.change(select, { target: { value: "fam-2" } });

    fireEvent.change(input, { target: { value: "Any trip plans?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    await waitFor(() => {
      expect(askFamilyAssistantMock).toHaveBeenLastCalledWith("fam-2", "Any trip plans?");
    });
    expect(await screen.findByText("Coorg trip next month.")).toBeInTheDocument();
  });

  it("renders AI activity proposal and creates activity only after explicit confirmation", async () => {
    askFamilyAssistantMock.mockResolvedValueOnce({
      family_id: "fam-1",
      family_name: "The Sharmas",
      question: "Plan dinner on 2028-01-10",
      reply: "I prepared a proposal for Family Dinner.",
      found_in_family_data: true,
      source_message_ids: [],
      sources: [],
      activity_proposal: {
        title: "Family Dinner",
        description: "Sunday dinner",
        category: "dinner",
        activity_date: "2028-01-10",
        start_time: "19:00",
        location: "Home",
        suggested_participant_ids: ["u2"],
        missing_fields: [],
        ready_to_confirm: true,
      },
      model_used: "sarvam-105b-conversations",
    });

    createFamilyActivityMock.mockResolvedValueOnce({
      id: "act-new",
      family_id: "fam-1",
      title: "Family Dinner",
      description: "Sunday dinner",
      category: "dinner",
      activity_date: "2028-01-10",
      status: "proposed",
      created_by: "u1",
      participants: [],
    });

    renderAssistant();
    await screen.findByRole("heading", { name: /Family AI Assistant/i });

    const input = screen.getByLabelText(/Ask a question about your family/i);
    fireEvent.change(input, { target: { value: "Plan dinner on 2028-01-10" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    expect(await screen.findByText(/Proposed Activity: Family Dinner/i)).toBeInTheDocument();
    expect(createFamilyActivityMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Confirm & Create Activity/i }));
    await waitFor(() => {
      expect(createFamilyActivityMock).toHaveBeenCalledWith(
        expect.objectContaining({
          family_id: "fam-1",
          title: "Family Dinner",
          activity_date: "2028-01-10",
        }),
      );
    });
    expect(await screen.findByText(/Created "Family Dinner"/i)).toBeInTheDocument();
  });
});
