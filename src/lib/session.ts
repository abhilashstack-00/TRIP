"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Profile } from "./types";

export type Me =
  | { status: "loading" }
  | { status: "out" }
  | { status: "in"; session: Session; profile: Profile; refreshProfile: () => Promise<void> };

/** The signed-in person and their profile, kept in step with Supabase Auth. */
export function useMe(): Me {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;
    let live = true;
    supabase()
      .from("profiles")
      .select("id, name")
      .eq("id", userId)
      .maybeSingle()
      .then(({ data }) => {
        if (live) setProfile(data ?? { id: userId, name: null });
      });
    return () => {
      live = false;
    };
  }, [userId]);

  if (session === undefined) return { status: "loading" };
  if (session === null) return { status: "out" };
  if (!profile || profile.id !== session.user.id) return { status: "loading" };

  return {
    status: "in",
    session,
    profile,
    refreshProfile: async () => {
      const { data } = await supabase().from("profiles").select("id, name").eq("id", session.user.id).maybeSingle();
      if (data) setProfile(data);
    },
  };
}
