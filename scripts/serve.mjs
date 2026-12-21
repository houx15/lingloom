#!/usr/bin/env node
// Serves the static export in ./out so a phone on the same network (for example over Tailscale)
// can open the app before it is deployed. Usage:
//   pnpm build && pnpm serve --host 0.0.0.0 --port 3210
// Flags: --host (default 127.0.0.1), --port (default 3210), --dir (default ./out).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const host = flag("host", process.env.HOST ?? "127.0.0.1");
const port = Number(flag("port", process.env.PORT ?? "3210"));
const root = path.resolve(flag("dir", "out"));

if (!fs.existsSync(path.join(root, "index.html"))) {
  console.error(`No static export in ${root}. Run "pnpm build" first.`);
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

/** Resolves a request path inside the export, or null when it escapes the directory or does not exist. */
export function resolveFile(rootDir, urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  const target = path.resolve(rootDir, `.${pathname}`);
  if (target !== rootDir && !target.startsWith(rootDir + path.sep)) return null;
  const candidates = [target, `${target}.html`, path.join(target, "index.html")];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}

const server = http.createServer((request, response) => {
  const urlPath = (request.url ?? "/").replace(/\/+/g, "/");
  const file = resolveFile(root, urlPath);
  if (!file) {
    const notFound = resolveFile(root, "/404.html");
    response.writeHead(notFound ? 404 : 404, { "content-type": notFound ? TYPES[".html"] : "text/plain; charset=utf-8", "cache-control": "no-cache" });
    response.end(notFound ? fs.readFileSync(notFound) : "Not found");
    return;
  }
  const immutable = urlPath.includes("/_next/static/");
  response.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
  });
  fs.createReadStream(file).pipe(response);
});

server.listen(port, host, () => {
  console.log(`Lingloom static export: serving ${root} at http://${host}:${port}/ (Ctrl+C to stop)`);
});
