/**
 * Security headers sent on every response.
 *
 * Enforced now (safe: they don't change how pages render):
 *  - X-Frame-Options / X-Content-Type-Options / Referrer-Policy / Permissions-Policy
 *
 * Content-Security-Policy is **Report-Only** on purpose. It never blocks
 * anything: the browser only logs "would have blocked" messages to the dev
 * console (F12 > Console). After a week of normal use with no warnings, rename
 * the key to "Content-Security-Policy" to enforce it. Next.js needs
 * 'unsafe-inline' for its inline bootstrap scripts until nonces are added.
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://vitals.vercel-insights.com https://va.vercel-scripts.com https://api.weather.gov",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ")

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Content-Security-Policy-Report-Only", value: csp },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  // Don't advertise the framework in a response header.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }]
  },
}

export default nextConfig
