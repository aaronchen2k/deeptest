import type {NextConfig} from 'next';

function platformApiOrigin(): string {
  return (process.env.PLATFORM_API_ORIGIN?.trim() || 'http://127.0.0.1:9001').replace(/\/+$/, '');
}

const developmentRewrites =
  process.env.NODE_ENV === 'development'
    ? {
        async rewrites() {
          return [
            {
              source: '/api/:path*',
              destination: `${platformApiOrigin()}/api/:path*`,
            },
          ];
        },
      }
    : {};

const nextConfig: NextConfig = {
  images: {unoptimized: true},
  ...developmentRewrites,
};

export default nextConfig;
