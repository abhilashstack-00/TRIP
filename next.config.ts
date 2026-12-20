import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets the dev server be opened as 127.0.0.1 as well as localhost: each is its own origin,
  // so you can sign in as two different friends in one browser to try the trip room together.
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  // Tells the browser whether to offer YouTube lookups, without giving it the key.
  env: { NEXT_PUBLIC_HAS_YOUTUBE: process.env.YOUTUBE_API_KEY ? "1" : "" },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
