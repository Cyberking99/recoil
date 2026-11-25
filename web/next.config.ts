import type { NextConfig } from "next";

// The dashboard is a static export served by the Cloudflare Worker in ../worker, which also answers /api/state
// from its Durable Object indexer. In `next dev`, point the client at a local `wrangler dev` with
// NEXT_PUBLIC_API_BASE=http://localhost:8787.
const nextConfig: NextConfig = {
  output: "export",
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
