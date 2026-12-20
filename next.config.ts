import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    unoptimized: true,
  },
  async redirects() {
    return [
      {
        source: "/listing/:slug",
        destination: "/services/:slug",
        permanent: true,
      },
      {
        source: "/listings",
        destination: "/services",
        permanent: true,
      },
      {
        source: "/listing-category/:slug",
        destination: "/categories/:slug",
        permanent: true,
      },
      {
        source: "/provider/:id",
        destination: "/providers/:id",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
