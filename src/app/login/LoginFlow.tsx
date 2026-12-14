"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useState, type FormEvent } from "react";
import { browser } from "react-dom";
import { errorText, IS_LOCAL_SUPABASE, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { Waiting } from "@/components/Waiting";
import { safeNext } from "@/lib/format";

// Five friend accounts, named 1 to 5 (see supabase/migrations/*_friend_accounts.sql).
// Behind the scenes friend N signs in with email friendN@kksquad.example and password "kksquad-pin-<PIN>".
const FRIENDS = [1, 2, 3, 4, 5];
const LAST_FRIEND = "kk-squad:last-friend";

const emailFor = (n: number) => `friend${n}@kksquad.example`;
const passwordFor = (pin: string) => `kksquad-pin-${pin}`;

export function LoginFlow() {
  use(browser("Sign-in happens in the browser."));
  const me = useMe();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  const [friend, setFriend] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(LAST_FRIEND));
    return FRIENDS.includes(saved) ? saved : null;
  });
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signedIn = me.status === "in";
  const named = signedIn && !!me.profile.name;

  useEffect(() => {
    if (named) router.replace(next);
  }, [named, next, router]);

  // Every friend account has a name (its number). If one ever lacks it, fill it in from the account.
  useEffect(() => {
    if (me.status !== "in" || me.profile.name) return;
    const n = /^friend(\d)@/.exec(me.session.user.email ?? "")?.[1];
    if (!n) return;
    supabase()
      .from("profiles")
      .update({ name: n })
      .eq("id", me.session.user.id)
      .then(() => me.refreshProfile());
  }, [me]);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (!friend) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase().auth.signInWithPassword({ email: emailFor(friend), password: passwordFor(pin) });
    setBusy(false);
    if (error) {
      return setError(
        error.code === "invalid_credentials"
          ? `That PIN didn't work for friend ${friend}. Check it and try again.`
          : errorText(error),
      );
    }
    localStorage.setItem(LAST_FRIEND, String(friend));
    setPin("");
  }

  if (me.status === "loading" || me.status === "error" || signedIn) return <Waiting problem={me.status === "error" ? me.message : null} />;

  return (
    <form className="panel" onSubmit={signIn} style={{ display: "grid", gap: 16 }}>
      <fieldset className="friend-pick">
        <legend>Which friend are you?</legend>
        <div>
          {FRIENDS.map((n) => (
            <label key={n} className={friend === n ? "on" : undefined}>
              <input
                type="radio"
                name="friend"
                value={n}
                checked={friend === n}
                onChange={() => {
                  setFriend(n);
                  setError(null);
                }}
              />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        PIN
        <input
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
          inputMode="numeric"
          autoComplete="current-password"
          placeholder="4 digits"
        />
      </label>
      <div>
        <button className="btn" disabled={busy || !friend || pin.length < 4}>
          {busy ? "Signing in…" : friend ? `Sign in as ${friend}` : "Sign in"}
        </button>
      </div>
      {IS_LOCAL_SUPABASE ? (
        <p className="sub" style={{ margin: 0 }}>
          Local test mode: every friend&apos;s PIN is 1234.
        </p>
      ) : null}
      {error ? (
        <div className="notice err" role="alert">
          {error}
        </div>
      ) : null}
    </form>
  );
}
