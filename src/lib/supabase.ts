import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** True when the app talks to the local Supabase stack (the sign-in screen then shows the test PIN). */
export const IS_LOCAL_SUPABASE = /\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(SUPABASE_URL);

/** The browser Supabase client. Row level security decides what each person can read and write. */
export function supabase(): SupabaseClient {
  if (!client) {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      throw new Error(
        "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local (see README).",
      );
    }
    client = createClient(SUPABASE_URL, SUPABASE_KEY);
  }
  return client;
}

/** Turns a Supabase or Postgres error into a sentence we can show people. */
export function errorText(error: unknown, fallback = "Something went wrong. Try again."): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message: unknown }).message);
    if (message) return message;
  }
  return fallback;
}
