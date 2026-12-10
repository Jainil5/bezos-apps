import type { NextConfig } from "next";

/**
 * `next dev` refuses cross-origin requests to its assets and endpoints unless the
 * requesting hostname is named here. Serving the dev server through a proxy or a
 * tunnel hostname therefore needs an entry — the production build does not, which is
 * why a demo or preview should run `npm run build && npm run serve`.
 *
 * BEZOS_ALLOWED_DEV_ORIGINS="preview-host.example.com,*.tunnel.example.com"
 * Hostnames only: no scheme, no port. `*` is one label, `**` is one or more.
 */
const allowedDevOrigins = (process.env.BEZOS_ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
};

export default nextConfig;
