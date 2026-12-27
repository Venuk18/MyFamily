import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoryLibraryPanel } from "./StoryLibraryPanel";

const listStories = vi.fn();
const contribute = vi.fn();
vi.mock("../../lib/api", () => ({
  listFamilyStories: (...args: unknown[]) => listStories(...args),
  contributeToStory: (...args: unknown[]) => contribute(...args),
}));

const story = {
  id: "s1", family_id: "f1", title: "The Garden", premise: "A hidden garden",
  genre: "Adventure", tone: "Warm", status: "active", created_by: "u1",
  chapters: [
    { id: "c1", chapter_number: 1, author_name: "Alex", is_ai_generated: false, content: "The gate opened." },
    { id: "c2", chapter_number: 2, author_name: "Companion", is_ai_generated: true, content: "A bird appeared." },
  ],
};

function renderLibrary(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><StoryLibraryPanel familyId="f1" familyName="Family" onClose={onClose} /></QueryClientProvider>);
}

describe("StoryLibraryPanel", () => {
  beforeEach(() => {
    listStories.mockReset().mockResolvedValue([story]);
    contribute.mockReset().mockResolvedValue(story);
  });

  it("navigates chapters and restores the full reading view", async () => {
    renderLibrary();
    await screen.findByText("The gate opened.");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("The gate opened.")).toBeInTheDocument();
    expect(screen.queryByText("A bird appeared.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("A bird appeared.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Read chapter"), { target: { value: "all" } });
    expect(screen.getByText("The gate opened.")).toBeInTheDocument();
    expect(screen.getByText("A bird appeared.")).toBeInTheDocument();
  });

  it("submits a contribution and closes with Escape", async () => {
    const close = vi.fn();
    renderLibrary(close);
    const input = await screen.findByPlaceholderText("Write what happens next in this fictional story...");
    fireEvent.change(input, { target: { value: "The bird sang." } });
    fireEvent.click(screen.getByRole("button", { name: "Add Chapter" }));
    await waitFor(() => expect(contribute).toHaveBeenCalledWith("s1", {
      content: "The bird sang.", twist_prompt: null, generate_ai_continuation: true,
    }));
    expect(await screen.findByText("Chapter added to the story.")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalled();
  });
});
