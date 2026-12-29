import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LoginPreloadScreen, PRELOAD_SESSION_KEY } from "./LoginPreloadScreen";

const getMyProfileMock = vi.fn();
const listFamiliesMock = vi.fn();
const listMyConversationsMock = vi.fn();
const listConversationMessagesMock = vi.fn();
const listFamilyActivitiesMock = vi.fn();
const getUpcomingOccasionsMock = vi.fn();
const getProactiveHomeBriefMock = vi.fn();

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    getMyProfile: (...args: unknown[]) => getMyProfileMock(...args),
    listFamilies: (...args: unknown[]) => listFamiliesMock(...args),
    listMyConversations: (...args: unknown[]) => listMyConversationsMock(...args),
    listConversationMessages: (...args: unknown[]) => listConversationMessagesMock(...args),
    listFamilyActivities: (...args: unknown[]) => listFamilyActivitiesMock(...args),
    getUpcomingOccasions: (...args: unknown[]) => getUpcomingOccasionsMock(...args),
    getProactiveHomeBrief: (...args: unknown[]) => getProactiveHomeBriefMock(...args),
  };
});

describe("LoginPreloadScreen", () => {
  beforeEach(() => {
    sessionStorage.clear();
    getMyProfileMock.mockReset();
    listFamiliesMock.mockReset();
    listMyConversationsMock.mockReset();
    listConversationMessagesMock.mockReset().mockResolvedValue([]);
    listFamilyActivitiesMock.mockReset().mockResolvedValue([]);
    getUpcomingOccasionsMock.mockReset().mockResolvedValue({ occasions: [] });
    getProactiveHomeBriefMock.mockReset().mockResolvedValue({ headline: "Welcome", dismiss_key: "k" });
  });

  it("preloads authorized data concurrently, caches it, and calls onComplete", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onComplete = vi.fn();

    getMyProfileMock.mockResolvedValueOnce({ id: "u1", full_name: "Venu Kumar", email: "v@x.com" });
    listFamiliesMock.mockResolvedValueOnce([{ id: "f1", name: "Sharmas", role: "owner", member_count: 6, created_by: "u1" }]);
    listMyConversationsMock.mockResolvedValueOnce([{ id: "c1", kind: "group", title: "Main Family", unread_count: 3, participants: [], created_by: "u1", created_at: "", updated_at: "" }]);

    render(
      <QueryClientProvider client={qc}>
        <LoginPreloadScreen userId="u1" fallbackName="Friend" onComplete={onComplete} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Your family space is ready!/i)).toBeInTheDocument();

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(sessionStorage.getItem(PRELOAD_SESSION_KEY)).toBe("u1");
    expect((qc.getQueryData(["my-profile"]) as { full_name: string }).full_name).toBe("Venu Kumar");
    expect(qc.getQueryData(["families"])).toHaveLength(1);
    expect(qc.getQueryData(["real-conversations"])).toHaveLength(1);
  });

  it("offers Retry and Continue when essential loading fails instead of hanging", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onComplete = vi.fn();

    getMyProfileMock.mockRejectedValueOnce(new Error("Network down"));
    listFamiliesMock.mockRejectedValueOnce(new Error("Network down"));
    listMyConversationsMock.mockRejectedValueOnce(new Error("Network down"));

    render(
      <QueryClientProvider client={qc}>
        <LoginPreloadScreen userId="u2" fallbackName="Arjun" onComplete={onComplete} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("button", { name: /Retry/i })).toBeInTheDocument();
    const cont = screen.getByRole("button", { name: /Continue to MyFamily/i });
    fireEvent.click(cont);
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });
});
