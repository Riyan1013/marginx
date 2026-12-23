import { NextResponse, type NextRequest } from "next/server"
import { upstreamHeaders } from "@/lib/safety/proxy-headers"

/**
 * Runs before the /api/v1 rewrite to the backend (next.config.ts). It only
 * sets request headers so the backend's rate limits can tell visitors apart
 * (lib/safety/proxy-headers.ts); it never changes the response.
 */
export function proxy(request: NextRequest) {
  const headers = upstreamHeaders(request.headers, {
    secret: process.env.MARGINX_PROXY_SECRET,
    onVercel: process.env.VERCEL === "1",
  })
  return NextResponse.next({ request: { headers } })
}

export const config = {
  matcher: "/api/v1/:path*",
}
