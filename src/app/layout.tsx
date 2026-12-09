import type { Metadata, Viewport } from "next";
import { Hind, Unbounded } from "next/font/google";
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
  title: "KK Squad",
  description:
    "Plan one trip inside India with your friends: chat, add places, vote on a shortlist and keep the budget in check.",
};

export const viewport: Viewport = {
  themeColor: "#13231f",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${unbounded.variable} ${hind.variable}`}>
      <body>{children}</body>
    </html>
  );
}
