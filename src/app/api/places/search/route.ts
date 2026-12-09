import { type NextRequest } from "next/server";
import { searchIndia } from "@/lib/osm";
import { userFromRequest } from "@/lib/server-auth";

// India-wide place search for "add a place by name". See src/lib/osm.ts for the source and its limits.

export async function GET(request: NextRequest) {
  if (!(await userFromRequest(request))) {
    return Response.json({ error: "Sign in to search places." }, { status: 401 });
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().replace(/\s+/g, " ");
  if (query.length < 2 || query.length > 100) {
    return Response.json({ error: "Type between 2 and 100 characters." }, { status: 400 });
  }

  try {
    const results = await searchIndia(query.toLowerCase());
    return Response.json({ results });
  } catch {
    return Response.json({ error: "Place search is not responding. Try again in a minute." }, { status: 502 });
  }
}
