import path from "node:path";
import type { NextConfig } from "next";

// The monorepo root (recoil/): lets the app import ../shared/abis and read ../shared/deployments.
const repoRoot = path.resolve(process.cwd(), "..");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingRoot: repoRoot,
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
