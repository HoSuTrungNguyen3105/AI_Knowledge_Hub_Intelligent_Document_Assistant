const nextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // No /api rewrites any more: the browser calls the backend service
  // directly at its real origin (NEXT_PUBLIC_BACKEND_URL, see
  // utils/wake-backend). BACKEND_URL survives only as the server-side
  // wake-ping target (instrumentation + proxy).
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
};

export default nextConfig;
