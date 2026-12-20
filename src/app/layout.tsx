import type { Metadata, Viewport } from "next";
import { Hind, Unbounded } from "next/font/google";
import gang from "@/images/captain-gang.jpg";
import "leaflet/dist/leaflet.css";
import "./globals.css";

const unbounded = Unbounded({
  variable: "--font-unbounded",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const hind = Hind({
  variable: "--font-hind",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://kk-squad.vercel.app"),
  title: "KK Squad",
  description:
    "Plan one trip inside India with your friends: chat, add places, plan the days and keep the budget in check.",
  // The picture WhatsApp and other apps show above a shared link.
  openGraph: {
    type: "website",
    siteName: "KK Squad",
    images: [{ url: gang.src, width: gang.width, height: gang.height, alt: "The captain running with the whole gang behind" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#fbf8f1",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${unbounded.variable} ${hind.variable}`}>
      <body>{children}</body>
    </html>
  );
}
