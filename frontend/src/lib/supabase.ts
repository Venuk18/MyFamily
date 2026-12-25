import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SupabaseConfigResult = {
  isConfigured: boolean;
  error: string | null;
  url: string;
  anonKey: string;
};

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateSupabaseConfig(
  rawUrl: string | undefined,
  rawAnonKey: string | undefined,
): SupabaseConfigResult {
  const url = (rawUrl ?? "").trim();
  const anonKey = (rawAnonKey ?? "").trim();

  if (!url && !anonKey) {
    return {
      isConfigured: false,
      error: "Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are missing or empty.",
      url: "",
      anonKey: "",
    };
  }

  if (!url) {
    return {
      isConfigured: false,
      error: "VITE_SUPABASE_URL is missing or empty.",
      url: "",
      anonKey: "",
    };
  }

  if (!isValidHttpUrl(url)) {
    return {
      isConfigured: false,
      error: "VITE_SUPABASE_URL must be a valid http:// or https:// URL.",
      url: "",
      anonKey: "",
    };
  }

  if (!anonKey) {
    return {
      isConfigured: false,
      error: "VITE_SUPABASE_ANON_KEY is missing or empty.",
      url: "",
      anonKey: "",
    };
  }

  return {
    isConfigured: true,
    error: null,
    url,
    anonKey,
  };
}

export function createConfiguredSupabaseClient(
  rawUrl: string | undefined,
  rawAnonKey: string | undefined,
): { client: SupabaseClient | null; config: SupabaseConfigResult } {
  const config = validateSupabaseConfig(rawUrl, rawAnonKey);
  if (!config.isConfigured) {
    return { client: null, config };
  }

  const client = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return { client, config };
}

const { client: supabaseClient, config: initialConfig } = createConfiguredSupabaseClient(
  import.meta.env.VITE_SUPABASE_URL as string | undefined,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
);

export const isSupabaseConfigured = initialConfig.isConfigured;
export const supabaseConfigError = initialConfig.error;
export const supabase = supabaseClient;
