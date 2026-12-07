import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

// The browser acceptance suite uses the real SDK sign-in path against its isolated
// local Supabase instance. This hook is absent from production builds.
type E2EWindow = Window & {
  __phase6E2ESignIn?: (email: string, password: string) => Promise<{
    error: string | null;
    hasSession: boolean;
    email: string | null;
  }>;
  __phase6E2EReadSession?: () => Promise<{ hasSession: boolean; email: string | null }>;
};
if (
  typeof window !== "undefined" &&
  process.env.NEXT_PUBLIC_E2E_TEST === "true" &&
  supabase
) {
  (window as E2EWindow).__phase6E2ESignIn = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    const current = await supabase.auth.getSession();
    return {
      error: error?.message ?? current.error?.message ?? null,
      hasSession: Boolean(current.data.session ?? data.session),
      email: current.data.session?.user.email ?? data.user?.email ?? null,
    };
  };
  (window as E2EWindow).__phase6E2EReadSession = async () => {
    const { data, error } = await supabase.auth.getSession();
    return {
      hasSession: !error && Boolean(data.session),
      email: data.session?.user.email ?? null,
    };
  };
}
