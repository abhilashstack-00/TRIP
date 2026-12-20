"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CaptainBadge, isCaptain } from "@/components/Captain";
import { nameColor } from "@/components/Flags";
import { clock } from "@/lib/format";
import { roadKm } from "@/lib/geo";
import { errorText } from "@/lib/supabase";
import type { Message, Place, TripPlace } from "@/lib/types";
import type { RoomPerson } from "./TripRoom";

type Props = {
  meId: string;
  messages: Message[];
  people: Record<string, RoomPerson>;
  numbered: { tp: TripPlace; n: number }[];
  main: Place;
  hilly: boolean;
  onSend: (body: string) => Promise<void>;
  onOpenPlan: () => void;
};

const LINK = /(https?:\/\/[^\s]+)/g;

/** Plain text with web links made clickable. */
function withLinks(text: string): ReactNode[] {
  return text.split(LINK).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function ChatPanel({ meId, messages, people, numbered, main, onSend, onOpenPlan }: Props) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      await onSend(body);
      setDraft("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSending(false);
    }
  }

  const byTripPlace = new Map(numbered.map((x) => [x.tp.id, x]));

  return (
    <>
      <div className="chat" ref={log} aria-live="polite" aria-label="Trip chat">
        {messages.length === 0 ? (
          <div className="empty">No messages yet. Say hi, or add the first place in Explore.</div>
        ) : null}
        {messages.map((m) => {
          const who = people[m.user_id];
          const card = m.trip_place_id ? byTripPlace.get(m.trip_place_id) : undefined;
          return (
            <div key={m.id} className={`msg${m.user_id === meId ? " me" : ""}`}>
              <div className="n" style={{ color: who ? nameColor(who.index) : "var(--mute)" }}>
                {isCaptain(who?.name) ? <CaptainBadge /> : null}
                {who?.name ?? "Someone who left"}
              </div>
              {withLinks(m.body)}
              {card ? (
                <div className="pc">
                  <button
                    type="button"
                    onClick={onOpenPlan}
                    aria-label={`${card.n}. ${card.tp.place.name}, ${roadKm(main, card.tp.place)} km from ${main.name}. Show in the plan`}
                    style={{ minHeight: 0, padding: 0, textAlign: "left", color: "inherit" }}
                  >
                    <b>
                      {card.n}. {card.tp.place.name}
                    </b>
                    , {card.tp.place.type.toLowerCase()}, {roadKm(main, card.tp.place)} km from {main.name}
                  </button>
                </div>
              ) : null}
              <time dateTime={m.created_at}>{clock(m.created_at)}</time>
            </div>
          );
        })}
      </div>
      <form className="addbar" onSubmit={send}>
        <input
          aria-label="Message"
          placeholder="Message the group"
          autoComplete="off"
          maxLength={2000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button className="btn" disabled={sending || !draft.trim()}>
          Send
        </button>
      </form>
      {error ? (
        <div className="notice err" role="alert" style={{ marginTop: 10 }}>
          {error}
        </div>
      ) : null}
    </>
  );
}
