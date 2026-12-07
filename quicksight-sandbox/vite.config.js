import { defineConfig, loadEnv } from "vite";
import { queryChatbot, readJson } from "./server/chatbot.js";
import { openHosting } from "./server/hosting.js";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ["OPENAI_", "LENSROOM_"]), ...process.env };
  return {
    server: { host: "127.0.0.1", cors: false,
      fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.lensroom/**", "**/*.sqlite*"] } },
    plugins: [{
      name: "lensroom-chatbot-bridge",
      configureServer(server) {
        const database = env.LENSROOM_DATABASE || resolve(".lensroom/hosting.sqlite");
        mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
        server.config.server.fs.deny.push(database, database + "-wal", database + "-shm");
        const hosting = openHosting(database, { env });
        server.middlewares.use(hosting.middleware);
        server.httpServer?.once("close", hosting.close);
        server.middlewares.use("/api/chatbot/query", async (request, response) => {
          if (request.method !== "POST") return json(response, 405, { error: "Use POST." });
          const origin = request.headers.origin;
          const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(request.headers.host || "");
          if (!localHost || (origin && origin !== `http://${request.headers.host}`) ||
              request.headers["sec-fetch-site"] === "cross-site") {
            return json(response, 403, { error: "Open Lensroom from its local URL to use the connector." });
          }
          if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
            return json(response, 415, { error: "Send an application/json request." });
          }

          const controller = new AbortController();
          response.once("close", () => controller.abort());
          try {
            const input = await readJson(request, 256 * 1024, 400);
            const rows = await queryChatbot(input, env, {
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
            });
            if (!response.destroyed) json(response, 200, { rows });
          } catch (error) {
            if (!response.destroyed) json(response, error.statusCode || 502, {
              error: error.statusCode ? error.message : "The chatbot request failed. Try again."
            });
          }
        });
      }
    }]
  };
});

function json(response, status, body) {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("cache-control", "no-store");
  response.end(JSON.stringify(body));
}
