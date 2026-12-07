import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openHosting } from "./hosting.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const database = process.env.LENSROOM_DATABASE || resolve(root, ".lensroom", "hosting.sqlite");
await mkdir(dirname(database), { recursive: true, mode: 0o700 });
const origin = process.env.LENSROOM_ORIGIN || "http://localhost:4173";
if (!/^https:\/\//.test(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
  throw new Error("Set LENSROOM_ORIGIN to an HTTPS origin or a local HTTP origin.");
}
if (new URL(origin).origin !== origin) throw new Error("Use an origin without a trailing slash or path.");
const service = openHosting(database, { origin, env: process.env });

if (process.argv[2] === "account") {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const password = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  try {
    const account = service.createAccount(process.argv[3], password);
    process.stdout.write(`${account.login} · ${account.id}\n`);
  } finally {
    service.close();
  }
} else {
  const types = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".html": "text/html" };
  const index = await readFile(resolve(root, "dist/index.html"));
  const staticPage = async (request, response) => {
    const pathname = new URL(request.url, origin).pathname;
    const asset = /^\/assets\/[\w.-]+\.(js|css|svg)$/.test(pathname);
    const page = pathname === "/" || pathname === "/workspace" || /^\/d\/[a-f0-9-]{36}$/.test(pathname);
    if (!["GET", "HEAD"].includes(request.method) || (!asset && !page)) {
      response.writeHead(404).end("Page not found.");
      return;
    }
    try {
      const body = asset ? await readFile(resolve(root, "dist", "." + pathname)) : index;
      response.writeHead(200, {
        "Content-Type": asset ? types[pathname.slice(pathname.lastIndexOf("."))] : types[".html"],
        "Cache-Control": asset ? "public, max-age=31536000, immutable" : "no-store"
      }).end(request.method === "HEAD" ? undefined : body);
    } catch {
      response.writeHead(404).end("File not found.");
    }
  };
  const server = createServer((request, response) => {
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (request.headers.host !== new URL(origin).host) return response.writeHead(403).end("Use the configured Lensroom origin.");
    service.middleware(request, response, () => staticPage(request, response));
  });
  server.listen(Number(process.env.PORT || 4173), process.env.HOST || "127.0.0.1", () => {
    process.stdout.write(`Lensroom hosting at ${origin}\n`);
  });
}
