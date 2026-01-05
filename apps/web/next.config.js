const apiProxyTarget = (process.env.API_PROXY_TARGET || "http://api:8080").replace(/\/$/, "");

/** @type {import("next").NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiProxyTarget}/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
