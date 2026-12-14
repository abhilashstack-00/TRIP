"use client";

import { useRouter } from "next/navigation";
import { use, useEffect, useState, type FormEvent } from "react";
import { browser } from "react-dom";
import { PlaceSearch } from "@/components/PlaceSearch";
import { errorText, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { Waiting } from "@/components/Waiting";
import type { Place } from "@/lib/types";

export function NewTripForm() {
  use(browser("Creating a trip needs your sign-in."));
  const me = useMe();
  const router = useRouter();

  const [destination, setDestination] = useState<Place | null>(null);
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [cap, setCap] = useState("15000");
  const [from, setFrom] = useState("Delhi");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signedOut = me.status === "out" || (me.status === "in" && !me.profile.name);
  useEffect(() => {
    if (signedOut) router.replace("/login?next=/trips/new");
  }, [signedOut, router]);

  if (me.status !== "in" || signedOut) return <Waiting problem={me.status === "error" ? me.message : null} />;

  const capNumber = Number(cap);
  const datesOk = !start || !end || end >= start;
  const ready = destination && name.trim() && datesOk && (!cap || (capNumber >= 500 && capNumber <= 1_000_000));

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!destination || !ready) return;
    setBusy(true);
    setError(null);
    const { data, error } = await supabase().rpc("create_trip", {
      p_name: name.trim(),
      p_main_place_id: destination.id,
      p_start_date: start || null,
      p_end_date: end || null,
      p_budget_cap_inr: cap ? capNumber : null,
      p_start_city: from.trim() || null,
    });
    if (error) {
      setBusy(false);
      return setError(errorText(error));
    }
    router.push(`/trips/${data}`);
  }

  return (
    <div style={{ display: "grid", gap: 22 }}>
      <section className="panel" style={{ display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 20 }}>1. Where to?</h2>
        {destination ? (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h3 style={{ fontSize: 18 }}>{destination.name}</h3>
              <div className="sub">{[destination.district, destination.state].filter(Boolean).join(", ")}</div>
            </div>
            <button type="button" className="ghost" onClick={() => setDestination(null)}>
              Change
            </button>
          </div>
        ) : (
          <PlaceSearch
            label="Main destination"
            placeholder="Manali, Goa, Coorg…"
            onPick={(p) => {
              setDestination(p);
              if (!name.trim()) setName(`${p.name.replace(/\s*\(.*\)$/, "")} with the gang`);
            }}
          />
        )}
      </section>

      <form className="panel" onSubmit={create} style={{ display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 20 }}>2. The details</h2>
        <label className="field">
          Trip name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Manali with the gang" />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          <label className="field">
            From
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="field">
            To
            <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </label>
          <label className="field">
            Budget cap per person (₹)
            <input
              inputMode="numeric"
              value={cap}
              onChange={(e) => setCap(e.target.value.replace(/\D/g, "").slice(0, 7))}
              placeholder="15000"
            />
          </label>
          <label className="field">
            Starting from
            <input value={from} onChange={(e) => setFrom(e.target.value)} maxLength={60} placeholder="Delhi" />
          </label>
        </div>
        {!datesOk ? <p className="sub" style={{ margin: 0, color: "var(--bad)" }}>The end date is before the start date.</p> : null}
        <div>
          <button className="btn" disabled={busy || !ready}>
            {busy ? "Opening the room…" : destination ? "Create the trip room" : "Pick a destination first"}
          </button>
        </div>
        {error ? (
          <div className="notice err" role="alert">
            {error}
          </div>
        ) : null}
      </form>
    </div>
  );
}
