/**
 * Headers the Next.js proxy (proxy.ts) adds to API requests on their way to
 * the backend, so the backend can tell visitors apart (backend/finance/safety).
 *
 * On Vercel, `x-real-ip` / `x-forwarded-for` hold the visitor's IP, set by
 * Vercel. The proxy copies it into `x-marginx-client-ip` and adds the shared
 * secret `MARGINX_PROXY_SECRET`, which the backend checks before trusting the
 * IP. Anything a browser sends in these two headers is removed first.
 *
 * Off Vercel (local dev) nothing is added: the backend then counts requests
 * by connecting address. Without the secret configured nothing is added
 * either, and everything works as before.
 */

export const SECRET_HEADER = "x-marginx-proxy-secret"
export const CLIENT_IP_HEADER = "x-marginx-client-ip"

/** The visitor IP from Vercel's own headers, or null when not on Vercel. */
export function vercelVisitorIp(headers: Headers, onVercel: boolean): string | null {
  if (!onVercel) return null
  const real = headers.get("x-real-ip")?.trim()
  if (real) return real
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return first || null
}

export function upstreamHeaders(
  incoming: Headers,
  env: { secret: string | undefined; onVercel: boolean },
): Headers {
  const headers = new Headers(incoming)
  headers.delete(SECRET_HEADER)
  headers.delete(CLIENT_IP_HEADER)
  const ip = vercelVisitorIp(incoming, env.onVercel)
  const secret = env.secret?.trim()
  if (secret && ip) {
    headers.set(SECRET_HEADER, secret)
    headers.set(CLIENT_IP_HEADER, ip)
  }
  return headers
}
