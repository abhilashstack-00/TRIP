import Image from "next/image";
import badge from "@/images/captain-badge.webp";
import gang from "@/images/captain-gang.jpg";

/** The friend who wears the captain badge, by the name on their account. It's only for fun: it gives no extra rights. */
const CAPTAIN = "2";

export const isCaptain = (name: string | undefined) => name === CAPTAIN;

export const captainBadge = badge;

/** The captain's face in a small circle, next to their name. */
export function CaptainBadge() {
  return <Image className="captain-badge" src={badge} alt="Captain" title="Captain" width={34} height={34} />;
}

/** The wide picture of the captain running with the gang behind. */
export function CaptainPicture() {
  return (
    <Image
      className="captain-picture"
      src={gang}
      alt="The captain running down a cartoon street with the whole gang chasing behind"
      sizes="(min-width: 720px) 688px, 92vw"
      preload
    />
  );
}
