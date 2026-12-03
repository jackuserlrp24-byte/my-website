import type { NextConfig } from "next";

const redirectUri = process.env.DISCORD_REDIRECT_URI || 'https://centraloperationsportal.com/api/auth/discord/callback';
const canonicalHost = new URL(redirectUri).host;
const twinHost = canonicalHost.startsWith('www.') ? canonicalHost.slice(4) : `www.${canonicalHost}`;

const nextConfig = {
  // Edge runtime setting for Cloudflare
  runtime: 'edge',

  experimental: { serverActions: { bodySizeLimit: '5mb' } },
  async redirects() {
    return [
      { source: '/dashboard/services', destination: '/services', permanent: false },
      { source: '/met-police/command', destination: '/command', permanent: false },
      { source: '/met-police/command/:path*', destination: '/command/:path*', permanent: false },
      {
        source: '/:path*',
        has: [{ type: 'host', value: twinHost }],
        destination: `https://${canonicalHost}/:path*`,
        permanent: false,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.discordapp.com',
      },
    ],
  },
} as any;

export default nextConfig;