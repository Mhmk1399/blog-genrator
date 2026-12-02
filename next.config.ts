import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.BLOG_LOCAL_ORIGIN ? { distDir: ".next-local" } : {}),
  async headers() {
    return [{source: "/preview/:path*", headers: [
      {key: "Cache-Control", value: "private, no-store, max-age=0"},
      {key: "Referrer-Policy", value: "no-referrer"},
      {key: "X-Robots-Tag", value: "noindex, nofollow"},
    ]}];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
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
