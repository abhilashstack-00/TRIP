import "server-only";
import { OUTSIDE_USER_AGENT } from "@/lib/server-auth";
import type { TalkVideo } from "@/lib/types";

// What people post about a place, from YouTube's official API (a free key in YOUTUBE_API_KEY, no card).
// Instagram has no such search, and Reddit needs its approval first, so those two stay as plain links.
//
// YouTube's rules shape this file: its numbers are shown exactly as it gives them and never mixed into a
// score of ours, and they may be kept for 30 days at most (we keep them a week). The free plan allows
// 100 searches a day, so a place is only looked up when someone asks, and the answer is shared by everyone.

const API = "https://www.googleapis.com/youtube/v3";
const KEEP_SECONDS = 7 * 24 * 60 * 60;
const MOST_VIDEOS = 5;

/** Thrown when the day's free searches are used up. */
export class TalkLimitError extends Error {}

/** Words that say what a place is, not which one: "Jogini Falls" is also posted as "Jogini Waterfall". */
const KIND_WORDS = new Set(
  "the and fall falls waterfall waterfalls lake beach temple mandir fort palace pass valley village town cave caves hill hills peak point viewpoint park national museum garden gardens island hot spring springs monastery gompa church mosque trek hotel resort cafe restaurant".split(" "),
);

const wordsOf = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Does this text name the place? YouTube also returns loosely related videos, which would mislead here. */
export function mentions(text: string, name: string): boolean {
  const all = wordsOf(name.split(",")[0]);
  const telling = all.filter((w) => w.length > 2 && !KIND_WORDS.has(w));
  const joined = wordsOf(text).join("");
  return (telling.length ? telling : all).every((w) => joined.includes(w));
}

async function youtube<T>(path: "search" | "videos", params: Record<string, string>): Promise<T> {
  const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
    headers: { "X-Goog-Api-Key": process.env.YOUTUBE_API_KEY!, "User-Agent": OUTSIDE_USER_AGENT },
    next: { revalidate: KEEP_SECONDS },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return res.json();
  const reason: string = (await res.json().catch(() => null))?.error?.errors?.[0]?.reason ?? "";
  if (res.status === 429 || /quota|limit/i.test(reason)) throw new TalkLimitError("YouTube's daily limit is used up");
  throw new Error(`YouTube answered ${res.status} ${reason}`);
}

type SearchBody = { items?: { id?: { videoId?: string } }[] };
type VideosBody = {
  items?: {
    id: string;
    snippet: { title: string; description?: string; channelTitle: string; publishedAt: string };
    statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  }[];
};

const count = (v: string | undefined) => (v === undefined ? null : Number(v));

/** Up to five YouTube videos that name the place, in YouTube's order, with their own numbers. */
export async function videosAbout(name: string, region: string): Promise<TalkVideo[]> {
  const found = await youtube<SearchBody>("search", {
    part: "snippet",
    type: "video",
    q: `${name} ${region}`.trim(),
    regionCode: "IN",
    safeSearch: "moderate",
    maxResults: "20",
  });
  const ids = (found.items ?? []).flatMap((i) => (i.id?.videoId ? [i.id.videoId] : []));
  if (!ids.length) return [];
  const videos = await youtube<VideosBody>("videos", { part: "snippet,statistics", id: ids.join(",") });
  return (videos.items ?? [])
    .filter((v) => mentions(`${v.snippet.title} ${v.snippet.description ?? ""}`, name))
    .slice(0, MOST_VIDEOS)
    .map((v) => ({
      id: v.id,
      title: v.snippet.title,
      channel: v.snippet.channelTitle,
      publishedAt: v.snippet.publishedAt,
      views: count(v.statistics?.viewCount),
      likes: count(v.statistics?.likeCount),
      comments: count(v.statistics?.commentCount),
    }));
}
