"use client";

import { useState } from "react";

/** Copy the invite link or send it straight to the WhatsApp group. */
export function InviteBar({ code, tripName, memberCount }: { code: string; tripName: string; memberCount: number }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/join/${code}`;
  const full = memberCount >= 8;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this invite link", link);
    }
  }

  if (full) {
    return <p className="hint" style={{ marginTop: 0 }}>The trip is full: 8 people is the most a room holds.</p>;
  }

  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Join "${tripName}" on KK Squad: ${link}`)}`;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 14 }}>
      <span className="sub">
        {memberCount} of 8 in. Invite the gang:
      </span>
      <button type="button" className="ghost" onClick={copy} aria-live="polite">
        {copied ? "Link copied" : "Copy invite link"}
      </button>
      <a className="ghost" href={whatsapp} target="_blank" rel="noopener noreferrer">
        Share on WhatsApp
      </a>
    </div>
  );
}
