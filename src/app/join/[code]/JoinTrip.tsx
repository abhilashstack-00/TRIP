"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import { errorText, supabase } from "@/lib/supabase";
import { useMe } from "@/lib/session";
import { Waiting } from "@/components/Waiting";
import { dateRange } from "@/lib/format";

type Preview = {
  trip_id: string;
  trip_name: string;
  destination: string;
  start_date: string | null;
  end_date: string | null;
  member_count: number;
  already_member: boolean;
  status: string;
};

export function JoinTrip({ code }: { code: string }) {
  use(browser("Joining a trip needs your sign-in."));
  const me = useMe();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsLogin = me.status === "out" || (me.status === "in" && !me.profile.name);
  const userId = me.status === "in" ? me.session.user.id : null;

  useEffect(() => {
    if (needsLogin) router.replace(`/login?next=${encodeURIComponent(`/join/${code}`)}`);
  }, [needsLogin, code, router]);

  useEffect(() => {
    if (!userId) return;
    supabase()
      .rpc("trip_invite_preview", { p_code: code })
      .then(({ data, error }) => {
        if (error) return setError(errorText(error));
        const row = (data as Preview[] | null)?.[0] ?? null;
        if (row?.already_member) router.replace(`/trips/${row.trip_id}`);
        else setPreview(row);
      });
  }, [userId, code, router]);

  async function join() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase().rpc("join_trip", { p_code: code });
    if (error) {
      setBusy(false);
      return setError(errorText(error));
    }
    router.replace(`/trips/${data}`);
  }

  if (error && preview === undefined) {
    return (
      <div className="notice err" role="alert">
        {error}
      </div>
    );
  }
  if (me.status !== "in" || needsLogin || preview === undefined) return <Waiting problem={me.status === "error" ? me.message : null} />;

  if (preview === null) {
    return (
      <div className="panel">
        <h2 style={{ fontSize: 20 }}>This invite link doesn&apos;t work</h2>
        <p className="sub">Ask your friend to send the link again from the trip room.</p>
        <Link href="/" className="ghost">
          Go to your trips
        </Link>
      </div>
    );
  }

  const when = dateRange(preview.start_date, preview.end_date);
  return (
    <div className="panel" style={{ display: "grid", gap: 12 }}>
      <h2 style={{ fontSize: 24 }}>{preview.trip_name}</h2>
      <p className="sub" style={{ margin: 0 }}>
        {[preview.destination, when, `${preview.member_count} already in`].filter(Boolean).join(" · ")}
      </p>
      <div>
        <button className="btn" onClick={join} disabled={busy}>
          {busy ? "Joining…" : `Join as ${me.profile.name}`}
        </button>
      </div>
      {error ? (
        <div className="notice err" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
