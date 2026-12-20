import type { Connect, Plugin } from "vite";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { errorText } from "../src/lib/errorText";
import { commands } from "./commands";
import { inVault } from "./files";

const PREFIX = "/api/noetic/";

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
};

function sendJson(res: ServerResponse, data: unknown, status = 200) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data ?? null));
}

/**
 * This API reads and writes files and runs git with no sign-in, so it answers only the page it
 * serves. A browser attaches Origin to cross-site requests; a different site open in another tab
 * must not be able to drive it.
 */
function isCrossOrigin(req: IncomingMessage): boolean {
  const { origin, host } = req.headers;
  if (!origin || !host) return false;
  return !URL.canParse(origin) || new URL(origin).host !== host;
}

async function readArgs(req: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}

/** `GET image?vault_path=…&rel_path=…`: an image in the notes, for an <img>. */
function sendImage(res: ServerResponse, query: URLSearchParams) {
  const file = inVault(query.get("vault_path") ?? "", query.get("rel_path"));
  const type = IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!type || !fs.existsSync(file)) {
    res.statusCode = 404;
    return res.end("File not found");
  }
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.end(fs.readFileSync(file));
}

const handle: Connect.NextHandleFunction = async (req, res, next) => {
  if (!req.url?.startsWith(PREFIX)) return next();
  if (isCrossOrigin(req)) return sendJson(res, { error: "Cross-origin requests are not allowed." }, 403);
  const { pathname, searchParams } = new URL(req.url, "http://localhost");
  const name = pathname.slice(PREFIX.length);
  try {
    if (name === "image") return sendImage(res, searchParams);
    if (!Object.hasOwn(commands, name)) return sendJson(res, { error: `Unknown command: ${name}` }, 404);
    const args = await readArgs(req);
    sendJson(res, await commands[name](args.vault_path || path.join(os.homedir(), "Noetic"), args));
  } catch (err) {
    console.error(`[Noetic] ${name} failed:`, err);
    sendJson(res, { error: errorText(err) }, 500);
  }
};

/** Gives the page in a browser (`vite`, `vite preview`) a backend working on a real notes folder. */
export function noeticPlugin(): Plugin {
  return {
    name: "noetic-backend",
    configureServer: (server) => void server.middlewares.use(handle),
    configurePreviewServer: (server) => void server.middlewares.use(handle),
  };
}
