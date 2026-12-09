"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useState, type FormEvent } from "react";
import { browser } from "react-dom";
import { errorText, IS_LOCAL_SUPABASE, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { safeNext } from "@/lib/format";

export function LoginFlow() {
  use(browser("Sign-in happens in the browser."));
  const me = useMe();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  const [digits, setDigits] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = me.status === "in" && !!me.profile.name;
  useEffect(() => {
    if (done) router.replace(next);
  }, [done, next, router]);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    const phone = "+91" + digits;
    setBusy(true);
    setError(null);
    const { error } = await supabase().auth.signInWithOtp({ phone });
    setBusy(false);
    if (error) return setError(errorText(error));
    setSentTo(phone);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase().auth.verifyOtp({ phone: sentTo, token: code, type: "sms" });
    setBusy(false);
    if (error) setError(errorText(error, "That code didn't work. Check it and try again."));
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    if (me.status !== "in") return;
    setBusy(true);
    setError(null);
    const { error } = await supabase().from("profiles").update({ name: name.trim() }).eq("id", me.session.user.id);
    if (error) {
      setBusy(false);
      return setError(errorText(error));
    }
    await me.refreshProfile();
    setBusy(false);
  }

  if (me.status === "loading" || done) return <p className="hint">Loading…</p>;

  const errorBox = error ? (
    <div className="notice err" role="alert" style={{ marginTop: 12 }}>
      {error}
    </div>
  ) : null;

  if (me.status === "in") {
    return (
      <form className="panel" onSubmit={saveName} style={{ display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 22 }}>What should your friends call you?</h2>
        <label className="field">
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            autoComplete="given-name"
            placeholder="Mani"
            autoFocus
          />
        </label>
        <div>
          <button className="btn" disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Continue"}
          </button>
        </div>
        {errorBox}
      </form>
    );
  }

  if (sentTo) {
    return (
      <form className="panel" onSubmit={verify} style={{ display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 22 }}>Enter the code</h2>
        <p className="sub" style={{ margin: 0 }}>
          We sent a 6-digit code to {sentTo.replace(/^\+91/, "+91 ")}.
        </p>
        <label className="field">
          One-time code
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            autoFocus
          />
        </label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn" disabled={busy || code.length !== 6}>
            {busy ? "Checking…" : "Sign in"}
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setSentTo(null);
              setCode("");
              setError(null);
            }}
          >
            Change number
          </button>
        </div>
        {errorBox}
      </form>
    );
  }

  return (
    <form className="panel" onSubmit={sendCode} style={{ display: "grid", gap: 14 }}>
      <h2 style={{ fontSize: 22 }}>Your mobile number</h2>
      <label className="field">
        Indian mobile number
        <span style={{ display: "flex", gap: 8 }}>
          <span className="ghost" aria-hidden="true" style={{ minHeight: 48 }}>
            +91
          </span>
          <input
            style={{ flex: 1 }}
            value={digits}
            onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").slice(0, 10))}
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="98765 43210"
            aria-label="10-digit mobile number"
            autoFocus
          />
        </span>
      </label>
      <div>
        <button className="btn" disabled={busy || !/^[6-9]\d{9}$/.test(digits)}>
          {busy ? "Sending…" : "Send code"}
        </button>
      </div>
      {IS_LOCAL_SUPABASE ? (
        <p className="sub" style={{ margin: 0 }}>
          Local test mode: use 90000 00001 to 90000 00005 with the code 123456. No SMS is sent.
        </p>
      ) : null}
      {errorBox}
    </form>
  );
}
