"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import { errorText, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { Waiting } from "@/components/Waiting";
import { dateRange } from "@/lib/format";

type TripRow = {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
  main: { name: string } | null;
  trip_members: { count: number }[];
};

export function HomeContent() {
  use(browser("Your sign-in is kept in this browser."));
  const me = useMe();
  const router = useRouter();
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userId = me.status === "in" ? me.session.user.id : null;
  const needsName = me.status === "in" && !me.profile.name;

  useEffect(() => {
    if (needsName) router.replace("/login?next=/");
  }, [needsName, router]);

  useEffect(() => {
    if (!userId) return;
    supabase()
      .from("trips")
      .select("id, name, start_date, end_date, status, main:places!trips_main_place_id_fkey(name), trip_members(count)")
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setError(errorText(error));
        else setTrips(data as unknown as TripRow[]);
      });
  }, [userId]);

  if (me.status === "loading" || me.status === "error") return <Waiting problem={me.status === "error" ? me.message : null} />;

  if (me.status === "out") {
    return (
      <div className="panel">
        <h2 style={{ fontSize: 22 }}>Sign in to plan together</h2>
        <p className="sub" style={{ margin: "8px 0 16px" }}>
          Pick your friend number and type your PIN, then create a trip and share the invite link in your WhatsApp group.
        </p>
        <Link href="/login" className="ghost btn" style={{ background: "var(--acc)", color: "var(--on-acc)", border: 0 }}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ fontSize: 22 }}>Hi {me.profile.name ?? "there"}, your trips</h2>
        <Link href="/trips/new" className="ghost" style={{ background: "var(--acc)", color: "var(--on-acc)", border: 0, fontWeight: 700 }}>
          Plan a new trip
        </Link>
      </div>

      {error ? (
        <div className="notice err" style={{ marginTop: 16 }} role="alert">
          {error}
        </div>
      ) : null}

      {trips === null && !error ? <p className="hint">Loading your trips…</p> : null}

      {trips?.length === 0 ? (
        <div className="empty" style={{ marginTop: 16 }}>
          No trips yet. Plan one, or open an invite link a friend sent you.
        </div>
      ) : null}

      <div style={{ marginTop: 8 }}>
        {trips?.map((t) => {
          const when = dateRange(t.start_date, t.end_date);
          const people = t.trip_members[0]?.count ?? 1;
          return (
            <Link key={t.id} href={`/trips/${t.id}`} className="trip-row">
              <div>
                <h3 style={{ fontSize: 18 }}>{t.name}</h3>
                <div className="sub">
                  {[t.main?.name, when, `${people} ${people === 1 ? "person" : "people"}`].filter(Boolean).join(" · ")}
                </div>
              </div>
              <span className="sub" aria-hidden="true">
                →
              </span>
            </Link>
          );
        })}
      </div>

      <p className="small">
        Signed in as {me.profile.name}.{" "}
        <button
          type="button"
          onClick={() => supabase().auth.signOut()}
          style={{ minHeight: 0, padding: 0, color: "var(--gem)", textDecoration: "underline" }}
        >
          Sign out
        </button>
      </p>
    </>
  );
}
