import { type NextRequest } from "next/server";
import { userFromRequest } from "@/lib/server-auth";
import { TalkLimitError, videosAbout } from "@/lib/talk-server";

// What people post about a place: /api/talk?name=Jogini Falls&region=Himachal Pradesh.
// See src/lib/talk-server.ts for where it comes from and its limits.

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to see what people post." }, { status: 401 });
  }
  if (!process.env.YOUTUBE_API_KEY) {
    return Response.json({ error: "YouTube isn't set up for this app yet." }, { status: 503 });
  }
  const name = (request.nextUrl.searchParams.get("name") ?? "").trim().slice(0, 120);
  const region = (request.nextUrl.searchParams.get("region") ?? "").trim().slice(0, 60);
  if (name.length < 2) return Response.json({ error: "Which place?" }, { status: 400 });

  try {
    return Response.json({ videos: await videosAbout(name, region) });
  } catch (err) {
    if (err instanceof TalkLimitError) {
      return Response.json({ error: "Today's free YouTube lookups are used up. They reset around 1:30 PM." }, { status: 429 });
    }
    // Logged so a wrong or restricted key shows up in the server logs.
    console.warn(`YouTube: ${err instanceof Error ? err.message : err}`);
    return Response.json({ error: "Couldn't reach YouTube just now. Try again in a minute." }, { status: 502 });
  }
}
