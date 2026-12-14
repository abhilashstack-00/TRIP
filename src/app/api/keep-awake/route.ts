import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";

// Supabase's free plan pauses a project after about a week with no activity. Vercel calls this once
// a day (see the cron in vercel.json) so the database stays awake while the group is quiet.
// It runs public.keep_awake(), which reads no table, so it is safe to leave open to anyone.

export async function GET() {
  await connection();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  const { error } = await sb.rpc("keep_awake");
  if (error) return Response.json({ awake: false }, { status: 502 });
  return Response.json({ awake: true });
}
