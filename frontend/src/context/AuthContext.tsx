import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { isSupabaseConfigured, supabase, supabaseConfigError } from "../lib/supabase";
import { clearClientTranslationCache } from "../components/MessageTranslateButton";
import { registerUsername } from "../lib/api";
import { useTtsPlayerStore } from "../store/ttsPlayerStore";

type SignUpResult = {
  needsEmailConfirmation: boolean;
};

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  isConfigured: boolean;
  configError: string | null;
  signIn: (identifier: string, password: string) => Promise<void>;
  signUp: (
    password: string,
    fullName: string,
    username: string,
    preferredLanguage?: string,
  ) => Promise<SignUpResult>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession((prev) => {
        if (prev?.user?.id && nextSession?.user?.id && prev.user.id !== nextSession.user.id) {
          queryClient.clear();
          clearClientTranslationCache();
          useTtsPlayerStore.getState().stop();
          try {
            sessionStorage.removeItem("myfamily_preloaded_user");
            localStorage.removeItem("myfamily.activeFamilyId");
          } catch {
            // ignore storage errors
          }
        }
        return nextSession ?? null;
      });
      setLoading(false);
      if (!nextSession) {
        queryClient.clear();
        try {
          sessionStorage.removeItem("myfamily_preloaded_user");
          localStorage.removeItem("myfamily.activeFamilyId");
        } catch {
          // ignore storage errors
        }
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [queryClient]);

  async function signIn(identifier: string, password: string): Promise<void> {
    if (!supabase) {
      throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    }
    const cleaned = identifier.trim().toLowerCase();
    const email = cleaned.includes("@") ? cleaned : `${cleaned}@myfamily.invalid`;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  }

  async function signUp(
    password: string,
    fullName: string,
    username: string,
    preferredLanguage = "en-IN",
  ): Promise<SignUpResult> {
    if (!supabase) {
      throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    }
    await registerUsername(
      username.trim().toLowerCase(),
      fullName.trim(),
      password,
      preferredLanguage,
    );
    try {
      await signIn(username, password);
    } catch {
      throw new Error("Your account was created. Please sign in with your username and password.");
    }
    return { needsEmailConfirmation: false };
  }

  async function requestPasswordReset(email: string): Promise<void> {
    if (!supabase) {
      throw new Error("Supabase is not configured.");
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw new Error(error.message);
  }

  async function updatePassword(newPassword: string): Promise<void> {
    if (!supabase) {
      throw new Error("Supabase is not configured.");
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
  }

  async function signOut(): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    queryClient.clear();
    clearClientTranslationCache();
    useTtsPlayerStore.getState().stop();
    try {
      sessionStorage.removeItem("myfamily_preloaded_user");
      sessionStorage.removeItem("myfamily_dismissed_home_brief");
      localStorage.removeItem("myfamily.activeFamilyId");
    } catch {
      // ignore storage errors
    }
    if (error) throw new Error(error.message);
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        isConfigured: isSupabaseConfigured,
        configError: supabaseConfigError,
        signIn,
        signUp,
        requestPasswordReset,
        updatePassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
