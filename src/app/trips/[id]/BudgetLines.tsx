"use client";

import { useState, type FormEvent } from "react";
import { money, type PricedPart } from "@/lib/budget";
import { inr } from "@/lib/format";
import { errorText } from "@/lib/supabase";
import type { BudgetPartKey, OwnCost } from "@/lib/types";

const MOST = 10_000_000;

type Props = {
  parts: PricedPart[];
  people: number;
  /** The plan is locked: amounts can be read but not changed. */
  locked: boolean;
  /** Saves the group's own amount for a line. */
  onSetOwnCost: (part: BudgetPartKey, own: OwnCost) => Promise<void>;
};

/** The lines of the budget. Any of them can be swapped for the group's own amount. */
export function BudgetLines({ parts, people, locked, onSetOwnCost }: Props) {
  const [editing, setEditing] = useState<{ key: BudgetPartKey; text: string; per: OwnCost["per"] } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Shown under the line it's about. */
  const [problem, setProblem] = useState<{ key: BudgetPartKey; text: string } | null>(null);

  function open(p: PricedPart) {
    setProblem(null);
    setEditing({ key: p.key, text: p.own ? String(p.own.amount) : "", per: p.own?.per ?? "person" });
  }

  function cancel() {
    setProblem(null);
    setEditing(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const { key, per } = editing;
    const text = editing.text.replace(/[₹,\s]/g, "");
    const amount = Math.round(Number(text));
    if (!/^\d+(\.\d+)?$/.test(text) || amount > MOST) {
      return setProblem({ key, text: `Type an amount in rupees, from ₹0 to ${inr(MOST)}.` });
    }
    setBusy(true);
    setProblem(null);
    try {
      await onSetOwnCost(key, { amount, per: people > 1 ? per : "person" });
      setEditing(null);
    } catch (err) {
      setProblem({ key, text: errorText(err, "That didn't save. Try again.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <dl className="plan-parts">
      {parts.map((p) => (
        <div key={p.key} className={p.own ? "own" : undefined}>
          <dt>
            {p.label}
            {p.own ? (
              <>
                <span className="sub">
                  <b>Your estimate</b>
                  {p.own.per === "group" && people > 1 ? `, ${inr(p.own.amount)} split ${people} ways` : ""}
                </span>
                <span className="sub">Website&apos;s calculation: {p.site[1] ? money(p.site) : "not counted"}</span>
              </>
            ) : (
              <span className="sub">{p.note}</span>
            )}
          </dt>
          <dd>
            {p.own || p.range[1] ? money(p.range) : "–"}
            {locked || editing?.key === p.key ? null : (
              <button type="button" className="plan-reset" disabled={busy} aria-label={`Edit ${p.label}`} onClick={() => open(p)}>
                Edit
              </button>
            )}
          </dd>
          {editing?.key === p.key && !locked ? (
            <dd className="own-edit">
              <form onSubmit={save}>
                <label className="field">
                  Your estimate (₹)
                  <input
                    autoFocus
                    inputMode="numeric"
                    maxLength={12}
                    placeholder={String(Math.round((p.site[0] + p.site[1]) / 200) * 100 || 500)}
                    value={editing.text}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") cancel();
                    }}
                  />
                </label>
                {people > 1 ? (
                  <label className="field">
                    This is
                    <select value={editing.per} onChange={(e) => setEditing({ ...editing, per: e.target.value as OwnCost["per"] })}>
                      <option value="person">per person</option>
                      <option value="group">for all {people}</option>
                    </select>
                  </label>
                ) : null}
                <div className="own-buttons">
                  <button className="btn" disabled={busy || !editing.text.trim()}>
                    {busy ? "Saving…" : "Save"}
                  </button>
                  <button type="button" className="ghost" onClick={cancel} disabled={busy}>
                    Cancel
                  </button>
                </div>
              </form>
            </dd>
          ) : null}
          {problem?.key === p.key ? (
            <dd className="own-problem" role="alert">
              {problem.text}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
