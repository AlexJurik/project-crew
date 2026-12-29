import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crewFoldersOnThisMachine, inventory, registeredJobs, upgradePreview } from "./inventory.mjs";
import { CREW_ROOT } from "./lock.mjs";

const PAGE_DIR = path.join(CREW_ROOT, "ui");
const ADDRESS_ONLY_THIS_MACHINE_REACHES = "127.0.0.1";
const TOKEN_HEADER = "x-crew-token";
const PAGE_FILES = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
};
const HEADERS_ON_EVERY_ANSWER = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const LOOKUPS = { "/api/jobs": registeredJobs, "/api/upgrade": upgradePreview };

function answer(response, status, type, body) {
  response.writeHead(status, { ...HEADERS_ON_EVERY_ANSWER, "Content-Type": type });
  response.end(body);
}

function answerJson(response, status, value) {
  answer(response, status, "application/json; charset=utf-8", JSON.stringify(value));
}

function refuse(response, status, why) {
  answerJson(response, status, { error: why });
}

function sameText(given, expected) {
  const [a, b] = [Buffer.from(`${given ?? ""}`), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

function askedOfThisMachine(request, port) {
  return [`${ADDRESS_ONLY_THIS_MACHINE_REACHES}:${port}`, `localhost:${port}`].includes(request.headers.host);
}

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

async function lookUp(lookup, url, where) {
  const asked = url.searchParams.get("crew") ?? "";
  const skillsDir = crewFoldersOnThisMachine(where).find((folder) => samePath(folder, asked));
  if (!skillsDir) return { status: 404, value: { error: "No such crew on this machine." } };
  try {
    return { status: 200, value: await lookup(skillsDir) };
  } catch (error) {
    return { status: 200, value: { ok: false, error: error.message.split("\n")[0], jobs: [], files: [] } };
  }
}

async function answerApi(response, url, where) {
  if (url.pathname === "/api/inventory") return answerJson(response, 200, await inventory(where));
  const lookup = LOOKUPS[url.pathname];
  if (!lookup) return refuse(response, 404, "Not found.");
  const { status, value } = await lookUp(lookup, url, where);
  answerJson(response, status, value);
}

function handler({ token, where, port }) {
  return async (request, response) => {
    try {
      if (!askedOfThisMachine(request, port())) return refuse(response, 403, "This console answers only on this machine.");
      if (request.method !== "GET") return refuse(response, 405, "The console only reads.");
      const url = new URL(request.url, `http://${ADDRESS_ONLY_THIS_MACHINE_REACHES}`);
      const page = PAGE_FILES[url.pathname];
      if (page) return answer(response, 200, page.type, readFileSync(path.join(PAGE_DIR, page.file)));
      if (!url.pathname.startsWith("/api/")) return refuse(response, 404, "Not found.");
      if (!sameText(request.headers[TOKEN_HEADER], token)) return refuse(response, 401, "Open the console with the link its command printed.");
      await answerApi(response, url, where);
    } catch (error) {
      refuse(response, 500, error.message.split("\n")[0]);
    }
  };
}

function closeNow(server) {
  return new Promise((closed) => {
    server.close(closed);
    server.closeAllConnections?.();
  });
}

export function startConsole({ port = 0, crewFolders = [], skillDirs } = {}) {
  const token = randomBytes(24).toString("base64url");
  const where = { crewFolders, ...(skillDirs ? { skillDirs } : {}) };
  const server = createServer(handler({ token, where, port: () => server.address().port }));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, ADDRESS_ONLY_THIS_MACHINE_REACHES, () => {
      const origin = `http://${ADDRESS_ONLY_THIS_MACHINE_REACHES}:${server.address().port}`;
      resolve({ origin, token, url: `${origin}/#${token}`, close: () => closeNow(server) });
    });
  });
}

function parseArgs(argv) {
  const args = { port: 0, crewFolders: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--port" && /^\d+$/.test(argv[i + 1] ?? "")) args.port = Number(argv[++i]);
    else if (argv[i] === "--crew" && argv[i + 1]) args.crewFolders.push(argv[++i]);
    else throw new Error("Usage: node ui.mjs [--port <number>] [--crew <skills folder> …]");
  }
  return args;
}

async function main() {
  const started = await startConsole(parseArgs(process.argv.slice(2)));
  console.log(`project-crew console: ${started.url}\nIt reads the crews on this machine and changes nothing. End this process to stop it.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
