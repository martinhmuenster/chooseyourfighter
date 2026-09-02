import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev only: lets a second browser identity on this machine (127.0.0.1 has
  // its own localStorage, so it plays as "the other device" in a two-player
  // test) and phones on the LAN load the dev bundle. Add your LAN IP here to
  // test from another device.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
};

export default nextConfig;
