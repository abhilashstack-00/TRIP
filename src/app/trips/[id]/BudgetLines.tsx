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
  /** Saves the group's own amount for a line, or with null goes back to the website's calculation. */
  onSetOwnCost: (part: BudgetPartKey, own: OwnCost | null) => Promise<void>;
  onResetOwnCosts: () => Promise<void>;
};

/** The lines of the budget. Any of them can be swapped for the group's own amount, and put back. */
export function BudgetLines({ parts, people, locked, onSetOwnCost, onResetOwnCosts }: Props) {
  const [editing, setEditing] = useState<{ key: BudgetPartKey; text: string; per: OwnCost["per"] } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Shown under the line it's about, or under the list for "Reset all". */
  const [problem, setProblem] = useState<{ key: BudgetPartKey | "all"; text: string } | null>(null);
  const ownLines = parts.filter((p) => p.own).length;

  async function run(key: BudgetPartKey | "all", work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      setEditing(null);
    } catch (err) {
      setProblem({ key, text: errorText(err, "That didn't save. Try again.") });
    } finally {
      setBusy(false);
    }
  }

  function open(p: PricedPart) {
    setProblem(null);
    setEditing({ key: p.key, text: p.own ? String(p.own.amount) : "", per: p.own?.per ?? "person" });
  }

  function cancel() {
    setProblem(null);
    setEditing(null);
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const { key, per } = editing;
    const text = editing.text.replace(/[₹,\s]/g, "");
    const amount = Math.round(Number(text));
    if (!/^\d+(\.\d+)?$/.test(text) || amount > MOST) {
      return setProblem({ key, text: `Type an amount in rupees, from ₹0 to ${inr(MOST)}.` });
    }
    run(key, () => onSetOwnCost(key, { amount, per: people > 1 ? per : "person" }));
  }

  return (
    <>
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
                  <span className="sub">
                    Website&apos;s calculation: {p.site[1] ? money(p.site) : "not counted"}{" "}
                    {locked ? null : (
                      <button
                        type="button"
                        className="plan-reset"
                        disabled={busy}
                        aria-label={`Reset ${p.label} to the website's calculation`}
                        onClick={() => run(p.key, () => onSetOwnCost(p.key, null))}
                      >
                        Reset
                      </button>
                    )}
                  </span>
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
      {ownLines && !locked ? (
        <button
          type="button"
          className="ghost own-reset"
          disabled={busy}
          onClick={() => {
            const ask = `Use the website's calculation for every line? This clears ${ownLines === 1 ? "the amount" : `the ${ownLines} amounts`} your group typed.`;
            if (window.confirm(ask)) run("all", onResetOwnCosts);
          }}
        >
          Reset all to the website&apos;s calculation
        </button>
      ) : null}
      {problem?.key === "all" ? (
        <p className="own-problem" role="alert">
          {problem.text}
        </p>
      ) : null}
    </>
  );
}
