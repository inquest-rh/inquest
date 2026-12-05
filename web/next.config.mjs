/** Static export for production (served by ../server.mjs); in dev the API is proxied to the engine on :3700. */
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const isExport = process.env.STATIC === "1";
export default {
  reactStrictMode: true,
  // the site imports the engine's own core/ and sdk/ files, so the browser seals and signs with the code we test
  experimental: { externalDir: true },
  outputFileTracingRoot: path.join(here, ".."),
  // one copy of ethers: the engine's, used by sdk/client.mjs and by the app
  webpack: (config) => { config.resolve.alias.ethers = path.join(here, "..", "node_modules", "ethers"); return config; },
  ...(isExport ? { output: "export", images: { unoptimized: true } } : {
    async rewrites() { return [{ source: "/api/:path*", destination: "http://127.0.0.1:3700/api/:path*" }]; }
  })
};
