import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import { AuthProvider } from "../context/AuthContext";
import { LoginPage } from "../pages/LoginPage";
import { createConfiguredSupabaseClient, validateSupabaseConfig } from "./supabase";

describe("Supabase configuration validation", () => {
  it("succeeds and initializes client when both variables are valid", () => {
    const { client, config } = createConfiguredSupabaseClient(
      "https://example.supabase.co",
      "public-anon-key-placeholder",
    );
    expect(config.isConfigured).toBe(true);
    expect(config.error).toBeNull();
    expect(client).not.toBeNull();
  });

  it("rejects missing URL", () => {
    const result = validateSupabaseConfig(undefined, "public-anon-key-placeholder");
    expect(result.isConfigured).toBe(false);
    expect(result.error).toMatch(/VITE_SUPABASE_URL is missing/i);
  });

  it("rejects missing anon key", () => {
    const result = validateSupabaseConfig("https://example.supabase.co", undefined);
    expect(result.isConfigured).toBe(false);
    expect(result.error).toMatch(/VITE_SUPABASE_ANON_KEY is missing/i);
  });

  it("rejects empty or whitespace-only values", () => {
    const { client, config } = createConfiguredSupabaseClient("   ", "   ");
    expect(config.isConfigured).toBe(false);
    expect(config.error).toMatch(/missing or empty/i);
    expect(client).toBeNull();
  });

  it("rejects invalid non-HTTP(S) URLs", () => {
    const badFormat = createConfiguredSupabaseClient("not-a-url", "key");
    expect(badFormat.config.isConfigured).toBe(false);
    expect(badFormat.config.error).toMatch(/valid http:\/\/ or https:\/\//i);
    expect(badFormat.client).toBeNull();

    const wrongProtocol = createConfiguredSupabaseClient("ftp://example.supabase.co", "key");
    expect(wrongProtocol.config.isConfigured).toBe(false);
    expect(wrongProtocol.client).toBeNull();
  });

  it("renders diagnostic banner without crashing when configuration is missing", () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthProvider>
            <LoginPage />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole("heading", { name: /Welcome back/i })).toBeInTheDocument();
  });
});
