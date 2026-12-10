/*
 * Production/demo server for the Bezos Business Suite.
 *
 * `next start` works too; this exists so the two things that decide whether an
 * external URL can reach the app are fixed in the repo instead of left to flags
 * someone has to remember:
 *
 *   1. the bind address — every interface (0.0.0.0), never loopback only, so a
 *      proxy in front of this container can actually connect;
 *   2. the port — one value, from PORT, so the link handed out matches what is
 *      listening.
 *
 * No response headers are added here on purpose. The app sets no
 * X-Frame-Options and no frame-ancestors CSP, which is what lets it render
 * inside an embedded preview. Adding a SAMEORIGIN/DENY framing policy would
 * blank that view while the app still looks healthy in a browser tab.
 *
 *   node server.js                      # 0.0.0.0:3100
 *   PORT=3000 node server.js            # any other port
 *   HOST=127.0.0.1 node server.js       # loopback only, e.g. a local smoke test
 *
 * Build first: npm run build
 */

const { createServer } = require("node:http");
const next = require("next");

const port = Number.parseInt(process.env.PORT || "3100", 10);
const hostname = process.env.HOST || "0.0.0.0";
/* This file exists to serve a build; NODE_ENV=development opts into the dev pipeline. */
const dev = process.env.NODE_ENV === "development";
process.env.NODE_ENV = dev ? "development" : "production";

const app = next({ dev, hostname, port, dir: __dirname });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  createServer((req, res) => {
    handle(req, res);
  })
    .listen(port, hostname, () => {
      console.log(`> ${dev ? "development" : "production"} server on http://${hostname}:${port}`);
      console.log("> sign in at /login — demo account alex@brewcafe.example / brewcafe-demo");
    })
    .on("error", (error) => {
      if (error && error.code === "EADDRINUSE") {
        console.error(`> port ${port} is already in use — stop the other listener or set PORT`);
        process.exit(1);
      }
      throw error;
    });
});
