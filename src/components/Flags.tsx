import { captainBadge, isCaptain } from "./Captain";

// The prayer-flag garland: one flag per friend in the trip, in the five prayer-flag colours.

export const FLAG_COLORS = ["var(--f1)", "var(--f2)", "var(--f3)", "var(--f4)", "var(--f5)"];

export function flagColor(index: number): string {
  return FLAG_COLORS[((index % FLAG_COLORS.length) + FLAG_COLORS.length) % FLAG_COLORS.length];
}

// The same colours, dark enough to read as a name in the chat (the white flag's friend gets dark ink).
const NAME_COLORS = ["var(--gem)", "var(--ink)", "var(--bad)", "var(--ok)", "var(--warn)"];

export const nameColor = (index: number) => NAME_COLORS[index % NAME_COLORS.length];

type Person = { id: string; name: string };

export function Flags({ people, label }: { people: Person[]; label?: string }) {
  const W = 600;
  const sag = (t: number) => 14 * (1 - t) ** 2 + 2 * 70 * t * (1 - t) + 14 * t * t;
  const count = Math.max(people.length, 1);
  const flagW = Math.min(68, (W / count) * 0.8);
  // The captain's face is a little bigger than a flag, but never touches the next one.
  const faceR = Math.min(36, (W / count) * 0.48);

  return (
    <svg
      className="flags"
      viewBox="0 0 600 130"
      role="img"
      aria-label={label ?? `Trip members: ${people.map((p) => (isCaptain(p.name) ? `${p.name} (captain)` : p.name)).join(", ")}`}
    >
      <path d="M0 14Q300 126 600 14" fill="none" stroke="var(--mute)" strokeWidth="1.5" />
      {people.map((p, i) => {
        const t = (i + 0.5) / count;
        const x = W * t;
        const y = sag(t);
        const half = flagW / 2;
        return (
          <g key={p.id}>
            <g className="flag">
              <path d={`M${x - half} ${y}h${flagW}v50l${-half} -8l${-half} 8z`} fill={flagColor(i)} stroke="var(--line)" strokeWidth="1.5" />
              {isCaptain(p.name) ? (
                <>
                  <image
                    href={captainBadge.src}
                    x={x - faceR}
                    y={y + 17 - faceR}
                    width={faceR * 2}
                    height={faceR * 2}
                    style={{ clipPath: "circle(50%)" }}
                  />
                  <circle cx={x} cy={y + 17} r={faceR} fill="none" stroke="var(--acc)" strokeWidth="3" />
                </>
              ) : (
                <text
                  x={x}
                  y={y + 30}
                  textAnchor="middle"
                  fontFamily="var(--font-unbounded)"
                  fontWeight="700"
                  fontSize="18"
                  fill="var(--ink)"
                >
                  {(p.name[0] ?? "?").toUpperCase()}
                </text>
              )}
            </g>
            <text x={x} y={y + 72} textAnchor="middle" fontSize="15" fill="var(--mute)" fontFamily="var(--font-hind)">
              {p.name.length > 10 ? p.name.slice(0, 9) + "…" : p.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
