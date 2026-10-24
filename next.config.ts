import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: {
    '/api/bar/drink-counter/document': ['./src/server/assets/world-at-the-bar.html'],
  },
};

export default nextConfig;
