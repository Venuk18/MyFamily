import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, test, vi } from "vitest";
import { FamilyMessageComposer } from "./FamilyMessageComposer";
import { createConversation, draftFamilyMessage, sendConversationMessage } from "../../lib/api";

vi.mock("../../components/VoiceMicRecorder", () => ({ VoiceMicRecorder: () => null }));
vi.mock("../../lib/api", () => ({
  createConversation: vi.fn(),
  draftFamilyMessage: vi.fn(),
  sendConversationMessage: vi.fn(),
}));

test("prepares a family message and sends only after review", async () => {
  vi.mocked(draftFamilyMessage).mockResolvedValue({
    recipient_id: "u2", content: "See you Sunday", clarification: null,
  });
  vi.mocked(createConversation).mockResolvedValue({ id: "c1" } as Awaited<ReturnType<typeof createConversation>>);
  vi.mocked(sendConversationMessage).mockResolvedValue({ id: "m1" } as Awaited<ReturnType<typeof sendConversationMessage>>);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FamilyMessageComposer familyId="f1" userId="u1" onClose={() => {}}
        members={[{ id: "m2", family_id: "f1", user_id: "u2", full_name: "Rajesh", email: "", role: "member" }]} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("What would you like to say?"), {
    target: { value: "Tell Rajesh See you Sunday" },
  });
  fireEvent.click(screen.getByText("Prepare message"));
  await screen.findByText("Send message");
  expect(sendConversationMessage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Send message"));
  await waitFor(() => expect(sendConversationMessage).toHaveBeenCalledWith("c1", { content: "See you Sunday" }));
});
