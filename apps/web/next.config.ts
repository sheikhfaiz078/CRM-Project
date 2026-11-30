import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * Content Security Policy for production builds (the dev server needs eval). Scripts and styles
 * only from this site; inline ones are allowed because Next.js streams inline hydration scripts.
 * No plugins, no framing, forms only to this site and to Cognito (sign-out redirects there).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.amazoncognito.com",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ...(process.env.NODE_ENV === 'production'
    ? [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        // Ignored by browsers over plain HTTP (local runs); enforced once served over HTTPS.
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
      ]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    // Product documents (PDF) can be up to 15 MB; the API checks type and size again.
    serverActions: { bodySizeLimit: '16mb' },
    // The proxy (session refresh) buffers request bodies; keep uploads intact through it.
    proxyClientMaxBodySize: '16mb',
  },
  // Self-contained server bundle for the Docker image. Only enabled in Docker/CI builds,
  // because creating it on Windows needs symlink privileges.
  output: process.env.NEXT_OUTPUT_STANDALONE === 'true' ? 'standalone' : undefined,
  // Trace files from the monorepo root so workspace packages are included in the bundle.
  outputFileTracingRoot: path.join(__dirname, '../../'),
  turbopack: {
    root: path.join(__dirname, '../../'),
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
