import type { NextConfig } from "next";

// FastAPI backend (see backend/main.py). Override with MARGINX_API_URL.
// 127.0.0.1 rather than localhost avoids IPv6 resolution surprises on Windows.
const API_URL = process.env.MARGINX_API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Proxy the versioned API through Next.js so the browser stays same-origin
  // (no CORS change is needed in the backend).
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${API_URL}/api/v1/:path*`,
      },
      {
        // Liveness probe for the sidebar status (also wakes a sleeping host).
        source: "/api/health",
        destination: `${API_URL}/health`,
      },
    ];
  },
};

export default nextConfig;
