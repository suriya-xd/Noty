import type { Plugin } from "vite";
import { exec, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import util from "node:util";

const execAsync = util.promisify(exec);
const execFileAsync = util.promisify(execFile);

/**
 * Runs git with an argument list. Nothing is passed through a shell, so values that came from a
 * request (remote URL, branch, name, email, token, commit message) can't be turned into commands.
 */
const git = (args: string[], cwd: string) => execFileAsync("git", args, { cwd });

/** The branch every notes repository keeps empty; workspaces are the other branches. */
const STORAGE_BRANCH = "main";

/** Branch names go to git as arguments; refuse anything that could be read as an option. */
function safeBranch(name: unknown): string {
  const value = typeof name === "string" ? name.trim() : "";
  if (!/^[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(value)) throw new Error(`Invalid branch name: ${value}`);
  return value;
}

/** Remote URLs: https or ssh forms only, never something git would read as an option. */
function safeRemoteUrl(url: unknown): string {
  const value = typeof url === "string" ? url.trim() : "";
  if (!/^(https:\/\/|http:\/\/|ssh:\/\/|git@)[^\s"'`$;&|<>]+$/.test(value)) throw new Error("Invalid remote URL");
  return value;
}

export function noeticPlugin(): Plugin {
  return {
    name: "vite-noetic-backend",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/noetic/")) {
          return next();
        }

        // This API reads and writes files and runs git with no sign-in, so it answers only the page
        // it serves. A browser attaches Origin to cross-site requests; a different site open in
        // another tab must not be able to drive it.
        const origin = req.headers.origin;
        if (origin && req.headers.host) {
          let originHost = "";
          try {
            originHost = new URL(origin).host;
          } catch {}
          if (originHost !== req.headers.host) {
            res.statusCode = 403;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Cross-origin requests are not allowed." }));
            return;
          }
        }

        const endpoint = req.url.replace("/api/noetic/", "").split("?")[0];

        // Parse JSON body or URL query parameters
        let body: Record<string, any> = {};
        if (req.url && req.url.includes("?")) {
          try {
            const urlObj = new URL(req.url, "http://localhost");
            for (const [key, val] of urlObj.searchParams.entries()) {
              body[key] = val;
            }
          } catch {}
        }
        if (req.method === "POST") {
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(chunk as Buffer);
            }
            const rawBody = Buffer.concat(chunks).toString();
            if (rawBody.trim()) {
              const parsed = JSON.parse(rawBody);
              body = { ...body, ...parsed };
            }
          } catch (e) {
            console.error("Failed to parse request body:", e);
          }
        }

        const userHome = process.env.USERPROFILE || process.env.HOME || process.cwd();
        const defaultVaultPath = path.join(userHome, "Noetic");
        const vaultPath = body.repo_path || body.vault_path || defaultVaultPath;

        const sendJson = (data: any, statusCode = 200) => {
          res.statusCode = statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        };

        const sendError = (msg: string, statusCode = 500) => {
          res.statusCode = statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: msg }));
        };

        try {
          switch (endpoint) {
            case "init_or_open_vault": {
              if (!fs.existsSync(vaultPath)) {
                fs.mkdirSync(vaultPath, { recursive: true });
              }
              const gitDir = path.join(vaultPath, ".git");
              const isGit = fs.existsSync(gitDir);
              if (!isGit) {
                try {
                  await execAsync("git init", { cwd: vaultPath });
                } catch {}
              }

              ensureInboxExcluded(vaultPath);
              let remoteUrl: string | null = null;
              try {
                const { stdout: rUrl } = await execAsync("git remote get-url origin", { cwd: vaultPath });
                remoteUrl = rUrl.trim() || null;
              } catch {}

              sendJson({
                path: vaultPath,
                name: path.basename(vaultPath),
                is_git_repo: true,
                remote_url: remoteUrl,
              });
              break;
            }

            case "list_rough_notes": {
              sendJson(listRoughNotes(vaultPath, String(body.workspace ?? "")));
              break;
            }

            case "list_vault_files": {
              if (!fs.existsSync(vaultPath)) {
                return sendJson([]);
              }
              const entries: any[] = [];
              const scanDir = (dir: string, baseRel: string = "") => {
                const items = fs.readdirSync(dir, { withFileTypes: true });
                for (const item of items) {
                  if (item.name.startsWith(".") || item.name === "node_modules" || item.name === "target" || item.name === "dist") {
                    continue;
                  }
                  const relPath = baseRel ? `${baseRel}/${item.name}` : item.name;
                  const fullPath = path.join(dir, item.name);
                  try {
                    const stat = fs.statSync(fullPath);
                    const isDir = item.isDirectory();
                    entries.push({
                      path: relPath,
                      name: item.name,
                      is_directory: isDir,
                      size_bytes: stat.size,
                      modified_ms: stat.mtimeMs,
                    });
                    if (isDir) {
                      scanDir(fullPath, relPath);
                    }
                  } catch {}
                }
              };
              scanDir(vaultPath);
              entries.sort((a, b) => {
                if (a.is_directory !== b.is_directory) {
                  return b.is_directory ? 1 : -1;
                }
                return a.path.localeCompare(b.path);
              });
              sendJson(entries);
              break;
            }

            case "raw":
            case "read_file_content": {
              let targetPath = body.full_path || body.path || "";
              if (!targetPath) return sendError("Missing file path", 400);
              if (!path.isAbsolute(targetPath)) {
                targetPath = path.join(vaultPath, targetPath);
              }
              if (!fs.existsSync(targetPath)) {
                if (endpoint === "raw" || req.method === "GET") {
                  res.statusCode = 404;
                  return res.end("File not found");
                }
                return sendJson("");
              }

              const ext = path.extname(targetPath).toLowerCase();
              const mimeMap: Record<string, string> = {
                ".png": "image/png",
                ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg",
                ".gif": "image/gif",
                ".svg": "image/svg+xml",
                ".webp": "image/webp",
                ".bmp": "image/bmp",
                ".ico": "image/x-icon",
              };

              // If it's the raw endpoint, or a GET request, or an image file: serve binary with correct mime
              if (endpoint === "raw" || req.method === "GET" || mimeMap[ext]) {
                const mime = mimeMap[ext] || "application/octet-stream";
                const buf = fs.readFileSync(targetPath);
                res.statusCode = 200;
                res.setHeader("Content-Type", mime);
                res.setHeader("Cache-Control", "public, max-age=3600");
                return res.end(buf);
              }

              const content = fs.readFileSync(targetPath, "utf-8");
              sendJson(content);
              break;
            }

            case "save_image_file": {
              let relPath = body.rel_path;
              const base64Data = body.data_base64;
              if (!relPath || !base64Data) return sendError("Missing rel_path or data_base64", 400);
              const targetPath = path.isAbsolute(relPath) ? relPath : path.join(vaultPath, relPath);
              const dir = path.dirname(targetPath);
              if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
              const pureBase64 = base64Data.replace(/^data:[^;]+;base64,/, "");
              fs.writeFileSync(targetPath, Buffer.from(pureBase64, "base64"));
              sendJson({ success: true, path: relPath });
              break;
            }

            case "write_file_content": {
              let targetPath = body.full_path || body.path || "";
              if (!targetPath) return sendError("Missing file path", 400);
              if (!path.isAbsolute(targetPath)) {
                targetPath = path.join(vaultPath, targetPath);
              }
              const dir = path.dirname(targetPath);
              if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
              }
              fs.writeFileSync(targetPath, body.content || "", "utf-8");
              sendJson({ success: true });
              break;
            }

            case "create_file": {
              const fullPath = path.join(vaultPath, body.rel_path);
              const dir = path.dirname(fullPath);
              if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
              if (!fs.existsSync(fullPath)) {
                const initialContent = body.rel_path.endsWith(".canvas")
                  ? JSON.stringify({ nodes: [], edges: [] }, null, 2)
                  : ""; // the title is the file name (inline title), not text in the note
                fs.writeFileSync(fullPath, initialContent, "utf-8");
              }
              sendJson({ success: true });
              break;
            }

            case "create_folder": {
              const fullPath = path.join(vaultPath, body.rel_path);
              if (!fs.existsSync(fullPath)) {
                fs.mkdirSync(fullPath, { recursive: true });
              }
              sendJson({ success: true });
              break;
            }

            case "delete_file": {
              const fullPath = path.join(vaultPath, body.rel_path);
              if (fs.existsSync(fullPath)) {
                if (fs.statSync(fullPath).isDirectory()) {
                  fs.rmSync(fullPath, { recursive: true, force: true });
                } else {
                  fs.unlinkSync(fullPath);
                }
              }
              sendJson({ success: true });
              break;
            }

            case "rename_file": {
              const oldPath = path.join(vaultPath, body.old_path);
              const newPath = path.join(vaultPath, body.new_path);
              if (fs.existsSync(oldPath)) {
                const parentDir = path.dirname(newPath);
                if (!fs.existsSync(parentDir)) {
                  fs.mkdirSync(parentDir, { recursive: true });
                }
                fs.renameSync(oldPath, newPath);
              }
              sendJson({ success: true });
              break;
            }

            case "get_repo_status": {
              const statusData = await getGitStatus(vaultPath);
              sendJson(statusData);
              break;
            }

            case "fetch_remote": {
              try {
                await git(["fetch", "--prune", "origin"], vaultPath);
              } catch (e) {
                console.warn("fetch failed (offline?):", e);
              }
              const statusData = await getGitStatus(vaultPath);
              sendJson(statusData);
              break;
            }

            case "sync_now": {
              // Like the app's backend, except an update to the open note isn't held for its
              // banner, and merges can't be undone.
              const before = await getGitStatus(vaultPath);
              if (!before.remote_url) {
                return sendError("Your notes are kept on this device. Sign in to back them up and sync them.");
              }
              if (!before.branch) return sendError("Choose or create a workspace first.");
              const branch = safeBranch(before.branch);
              await git(["update-ref", "-d", `refs/noetic/incoming/${branch}`], vaultPath).catch(() => {});
              await settleHeld(vaultPath, branch);
              await commitAll(vaultPath, `Notes update: ${new Date().toISOString()}`);
              await git(["fetch", "--prune", "origin"], vaultPath).catch((e) => {
                throw new Error(`Kept on this device, not uploaded yet: Couldn't reach your cloud storage: ${e.message}`);
              });

              const fetched = await getGitStatus(vaultPath);
              let notices: string[] = [];
              if (fetched.behind_count > 0) notices = await mergeWorkspace(vaultPath, branch, `origin/${branch}`);
              const merged = await getGitStatus(vaultPath);
              if (merged.ahead_count > 0) {
                try {
                  await git(["push", "-u", "origin", branch], vaultPath);
                } catch (pushErr: any) {
                  return sendError(`Kept on this device, not uploaded yet: ${pushErr.message}`);
                }
              }
              // Commits made in other workspaces go up too; updates for them wait until they are opened.
              for (const w of await otherWorkspacesWaiting(vaultPath, branch)) {
                if (w.ready) await git(["push", "origin", w.name], vaultPath).catch(() => {});
              }
              await cleanUpRoughNotes(vaultPath, branch);
              const conflicts = await conflictFiles(vaultPath, branch);
              sendJson({
                success: true,
                message:
                  conflicts.length > 0
                    ? `Synced, except ${conflicts.length} note(s) changed in the same place here and on another device. Open the marked note to choose a version.`
                    : fetched.behind_count + merged.ahead_count > 0
                    ? "Synced. Your notes are up to date."
                    : "Everything is up to date.",
                state: (await getGitStatus(vaultPath)).state,
                conflicts,
                notices,
              });
              break;
            }

            case "get_conflicts": {
              const workspace = await currentWorkspace(vaultPath);
              sendJson(workspace ? await conflictFiles(vaultPath, safeBranch(workspace)) : []);
              break;
            }

            case "apply_update": {
              // Updates to the open note aren't held here, so there is never one waiting.
              sendJson({ success: true, message: "Updated.", state: (await getGitStatus(vaultPath)).state, conflicts: [], notices: [] });
              break;
            }

            case "settle_merge": {
              sendJson(await getGitStatus(vaultPath));
              break;
            }

            case "get_vault_config": {
              let remoteUrl: string | null = null;
              try {
                const { stdout: rUrl } = await execAsync("git remote get-url origin", { cwd: vaultPath });
                remoteUrl = rUrl.trim() || null;
              } catch {}

              const branch = (await currentWorkspace(vaultPath)) ?? "";

              let userName: string | null = null;
              let userEmail: string | null = null;
              try {
                const { stdout: n } = await execAsync("git config user.name", { cwd: vaultPath });
                userName = n.trim() || null;
              } catch {}
              try {
                const { stdout: e } = await execAsync("git config user.email", { cwd: vaultPath });
                userEmail = e.trim() || null;
              } catch {}

              let hasToken = false;
              try {
                const { stdout: t } = await execAsync("git config noetic.token", { cwd: vaultPath });
                hasToken = Boolean(t.trim());
              } catch {}

              sendJson({
                vault_path: vaultPath,
                remote_url: remoteUrl,
                branch,
                user_name: userName,
                user_email: userEmail,
                has_token: hasToken,
              });
              break;
            }

            case "set_vault_config": {
              const cfg = body.config || body;
              if (cfg.user_name) {
                await git(["config", "user.name", String(cfg.user_name).trim()], vaultPath);
              }
              if (cfg.user_email) {
                await git(["config", "user.email", String(cfg.user_email).trim()], vaultPath);
              }
              if (cfg.github_token !== undefined) {
                await git(["config", "noetic.token", String(cfg.github_token).trim()], vaultPath);
              }

              // Return updated config
              let remoteUrl: string | null = null;
              try {
                const { stdout: rUrl } = await execAsync("git remote get-url origin", { cwd: vaultPath });
                remoteUrl = rUrl.trim() || null;
              } catch {}

              const currentBranch = (await currentWorkspace(vaultPath)) ?? "";

              sendJson({
                vault_path: vaultPath,
                remote_url: remoteUrl,
                branch: currentBranch,
                user_name: cfg.user_name || null,
                user_email: cfg.user_email || null,
                has_token: Boolean(cfg.github_token),
              });
              break;
            }

            case "github_start_device_flow": {
              const clientId = body.client_id || "Ov23liegRfd4WTYsq3Cf";
              try {
                const formBody = new URLSearchParams({
                  client_id: clientId,
                  scope: "repo,read:user,user:email",
                });
                const res = await fetch("https://github.com/login/device/code", {
                  method: "POST",
                  headers: {
                    Accept: "application/json",
                    "Content-Type": "application/x-www-form-urlencoded",
                  },
                  body: formBody.toString(),
                });
                const data = await res.json();
                sendJson(data);
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                sendError(`Device flow initiation failed: ${msg}`, 500);
              }
              break;
            }

            case "github_refresh_token": {
              const clientId = body.client_id || "Ov23liegRfd4WTYsq3Cf";
              if (!body.refresh_token) return sendError("refresh_token is required", 400);
              try {
                const res = await fetch("https://github.com/login/oauth/access_token", {
                  method: "POST",
                  headers: {
                    Accept: "application/json",
                    "Content-Type": "application/x-www-form-urlencoded",
                  },
                  body: new URLSearchParams({
                    client_id: clientId,
                    grant_type: "refresh_token",
                    refresh_token: String(body.refresh_token).trim(),
                  }).toString(),
                });
                const data = await res.json();
                if (data.access_token) {
                  sendJson({
                    status: "approved",
                    access_token: data.access_token,
                    token_type: data.token_type,
                    scope: data.scope,
                    refresh_token: data.refresh_token,
                    expires_in: data.expires_in,
                    refresh_token_expires_in: data.refresh_token_expires_in,
                  });
                } else if (data.error === "bad_refresh_token" || data.error === "unauthorized") {
                  sendJson({ status: "expired", error_description: data.error_description });
                } else {
                  sendError(`GitHub couldn't renew the sign-in (${data.error || "unknown"}).`, 502);
                }
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                sendError(`Couldn't connect to GitHub: ${msg}`, 502);
              }
              break;
            }

            case "github_poll_device_token": {
              const clientId = body.client_id || "Ov23liegRfd4WTYsq3Cf";
              const deviceCode = body.device_code;
              if (!deviceCode) {
                return sendError("device_code is required", 400);
              }
              try {
                const formBody = new URLSearchParams({
                  client_id: clientId,
                  device_code: deviceCode,
                  grant_type: "urn:ietf:params:oauth:grant-type:device_code",
                });
                const res = await fetch("https://github.com/login/oauth/access_token", {
                  method: "POST",
                  headers: {
                    Accept: "application/json",
                    "Content-Type": "application/x-www-form-urlencoded",
                  },
                  body: formBody.toString(),
                });
                const data = await res.json();
                if (data.access_token) {
                  sendJson({
                    status: "approved",
                    access_token: data.access_token,
                    token_type: data.token_type,
                    scope: data.scope,
                    refresh_token: data.refresh_token,
                    expires_in: data.expires_in,
                    refresh_token_expires_in: data.refresh_token_expires_in,
                  });
                } else if (data.error === "authorization_pending") {
                  sendJson({
                    status: "pending",
                    interval: data.interval || 5,
                    error_description: data.error_description,
                  });
                } else if (data.error === "slow_down") {
                  sendJson({
                    status: "slow_down",
                    interval: data.interval || 10,
                    error_description: data.error_description,
                  });
                } else if (data.error === "expired_token") {
                  sendJson({
                    status: "expired",
                    error_description: data.error_description || "Device code expired.",
                  });
                } else if (data.error === "access_denied") {
                  sendJson({
                    status: "denied",
                    error_description: data.error_description || "Access denied by user.",
                  });
                } else {
                  sendJson({
                    status: "error",
                    error_description: data.error_description || data.error || "Unknown error",
                  });
                }
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                sendError(`Device flow polling failed: ${msg}`, 500);
              }
              break;
            }

            case "connect_vault": {
              const targetPath = body.vault_path || vaultPath;
              const remoteUrl = body.remote_url;
              const token = body.github_token;
              const userName = body.user_name;
              const userEmail = body.user_email;

              if (!remoteUrl) {
                return sendError("Remote URL is required", 400);
              }

              if (!fs.existsSync(targetPath)) {
                fs.mkdirSync(targetPath, { recursive: true });
              }
              if (!fs.existsSync(path.join(targetPath, ".git"))) {
                await git(["init"], targetPath);
              }

              let hasOrigin = false;
              try {
                await git(["remote", "get-url", "origin"], targetPath);
                hasOrigin = true;
              } catch {}
              await git(["remote", hasOrigin ? "set-url" : "add", "origin", safeRemoteUrl(remoteUrl)], targetPath);

              ensureInboxExcluded(targetPath);
              if (userName) await git(["config", "user.name", String(userName)], targetPath);
              if (userEmail) await git(["config", "user.email", String(userEmail)], targetPath);
              if (token) await git(["config", "noetic.token", String(token)], targetPath);

              await git(["fetch", "--prune", "origin"], targetPath);

              // The storage branch stays empty; create it if the repository is brand new.
              if (!(await refExists(targetPath, `refs/remotes/origin/${STORAGE_BRANCH}`))) {
                const root = await emptyRootCommit(targetPath);
                await git(["push", "origin", `${root}:refs/heads/${STORAGE_BRANCH}`], targetPath);
                await git(["fetch", "--prune", "origin"], targetPath);
              }

              sendJson(await listWorkspaces(targetPath));
              break;
            }

            case "list_workspaces": {
              if (body.refresh) {
                try {
                  await git(["fetch", "--prune", "origin"], vaultPath);
                } catch {}
              }
              sendJson(await listWorkspaces(vaultPath));
              break;
            }

            case "create_workspace": {
              const name = String(body.name ?? "").trim().split(/\s+/).filter(Boolean).join("-");
              if (!name) return sendError("Give the workspace a name.", 400);
              if (name.toLowerCase() === STORAGE_BRANCH || name.toUpperCase() === "HEAD") {
                return sendError(`"${name}" is reserved. Pick a different name.`, 400);
              }
              let valid = !name.startsWith("-") && !name.includes("/");
              if (valid) {
                try {
                  await git(["check-ref-format", "--branch", name], vaultPath);
                } catch {
                  valid = false;
                }
              }
              if (!valid) {
                return sendError("Workspace names can use letters, numbers, spaces, dashes and underscores.", 400);
              }
              const existing = await listWorkspaces(vaultPath);
              if (existing.workspaces.some((w) => w.toLowerCase() === name.toLowerCase())) {
                return sendError(`A workspace named "${name}" already exists.`, 400);
              }

              if (existing.current) {
                // A later workspace starts blank; the open one is saved first.
                await saveBeforeLeaving(vaultPath, existing.current);
                await git(["branch", name, await workspaceBase(vaultPath)], vaultPath);
                await git(["checkout", "-f", name], vaultPath);
                removeEmptyFolders(vaultPath);
              } else {
                // The first workspace on this device takes the notes already in the folder.
                const base = await workspaceBase(vaultPath);
                await git(["update-ref", `refs/heads/${name}`, base], vaultPath);
                await git(["symbolic-ref", "HEAD", `refs/heads/${name}`], vaultPath);
                await git(["reset", "-q"], vaultPath);
                if (!hasNotes(vaultPath)) {
                  fs.writeFileSync(path.join(vaultPath, "Welcome.md"), WELCOME_NOTE, "utf-8");
                }
                await commitAll(vaultPath, "First notes in this workspace");
              }

              try {
                await git(["push", "-u", "origin", name], vaultPath);
              } catch {}
              sendJson(await getGitStatus(vaultPath));
              break;
            }

            case "switch_workspace": {
              const name = String(body.name ?? "").trim();
              const list = await listWorkspaces(vaultPath);
              if (list.current === name) return sendJson(await getGitStatus(vaultPath));
              if (!list.workspaces.includes(name)) {
                return sendError(`The workspace "${name}" no longer exists.`, 400);
              }
              const target = safeBranch(name);

              if (list.current) {
                await saveBeforeLeaving(vaultPath, list.current);
              }
              if (!(await refExists(vaultPath, `refs/heads/${target}`))) {
                await git(["branch", target, `origin/${target}`], vaultPath);
              }
              if (list.current) {
                await git(["checkout", "-f", target], vaultPath);
                for (const [p, note] of Object.entries(loadHeld(vaultPath, target))) writeDisk(vaultPath, p, note.local ?? null);
                removeEmptyFolders(vaultPath);
              } else {
                // Notes in the folder belong to no workspace yet: keep them, refuse on a name clash.
                try {
                  await git(["checkout", target], vaultPath);
                } catch {
                  return sendError(
                    "Some notes on this device have the same names as notes in this workspace. Rename or move them, then try again.",
                    400
                  );
                }
              }
              sendJson(await getGitStatus(vaultPath));
              break;
            }

            case "resolve_conflicts": {
              const resolutions: any[] = body.resolutions || [];
              const workspace = await currentWorkspace(vaultPath);
              if (!workspace) return sendError("Choose or create a workspace first.", 400);
              const branch = safeBranch(workspace);
              const held = loadHeld(vaultPath, branch);
              for (const r of resolutions) {
                const p = vaultRelative(vaultPath, r.path);
                if (held[p]?.waiting !== "conflict") return sendError(`"${p}" no longer needs a choice. Sync again.`, 400);
                if (r.remote_id && r.remote_id !== (await headId(vaultPath, p))) {
                  return sendError(`"${p}" changed again on another device. Open it again to see the newest version.`, 400);
                }
              }
              for (const r of resolutions) {
                const p = vaultRelative(vaultPath, r.path);
                if (r.resolution_type === "remote") writeDisk(vaultPath, p, await headText(vaultPath, p));
                else if (r.resolution_type !== "local") writeDisk(vaultPath, p, r.custom_content ?? "");
                delete held[p];
              }
              saveHeld(vaultPath, branch, held);
              await commitAll(vaultPath, `Chose versions: ${new Date().toISOString()}`);
              sendJson(await getGitStatus(vaultPath));
              break;
            }

            default:
              sendError(`Unknown endpoint: ${endpoint}`, 404);
          }
        } catch (err: any) {
          console.error(`Error in endpoint ${endpoint}:`, err);
          sendError(err.message || String(err), 500);
        }
      });
    },
  };
}

const WELCOME_NOTE =
  "Noetic keeps your notes as plain Markdown files on this device and backs them up to your account.\n\n- **Sync now** uploads your changes and brings in the ones made on your other devices.\n- **Workspaces** keep separate sets of notes apart, for example Personal and Work. Switch or add one from the workspace menu.\n";

async function refExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await git(["rev-parse", "--verify", "--quiet", ref], cwd);
    return true;
  } catch {
    return false;
  }
}

/** The open workspace: the checked-out branch, unless it has no saves yet or is the storage branch. */
async function currentWorkspace(cwd: string): Promise<string | null> {
  try {
    const { stdout } = await git(["symbolic-ref", "--short", "-q", "HEAD"], cwd);
    const name = stdout.trim();
    if (!name || name === STORAGE_BRANCH) return null;
    return (await refExists(cwd, `refs/heads/${name}`)) ? name : null;
  } catch {
    return null;
  }
}

async function listWorkspaces(cwd: string): Promise<{ current: string | null; workspaces: string[] }> {
  const names = new Set<string>();
  try {
    const { stdout } = await git(
      ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"],
      cwd
    );
    for (const ref of stdout.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const name = ref.replace(/^refs\/heads\//, "").replace(/^refs\/remotes\/origin\//, "");
      if (name !== STORAGE_BRANCH && name !== "HEAD") names.add(name);
    }
  } catch {}
  const workspaces = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  return { current: await currentWorkspace(cwd), workspaces };
}

/** A commit with no files and no parent. */
async function emptyRootCommit(cwd: string): Promise<string> {
  // Git's well-known id for a tree with nothing in it; written so it exists before it is pushed.
  let tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
  try {
    const { stdout: written } = await git(["hash-object", "-t", "tree", "-w", os.devNull], cwd);
    tree = written.trim() || tree;
  } catch {}
  const { stdout } = await git(["commit-tree", tree, "-m", "Noetic storage"], cwd);
  return stdout.trim();
}

/** Where a new workspace starts: the empty commit on the storage branch. */
async function workspaceBase(cwd: string): Promise<string> {
  const ref = `refs/remotes/origin/${STORAGE_BRANCH}`;
  if (await refExists(cwd, ref)) {
    const { stdout: files } = await git(["ls-tree", "--name-only", ref], cwd);
    if (!files.trim()) {
      const { stdout } = await git(["rev-parse", ref], cwd);
      return stdout.trim();
    }
  }
  return emptyRootCommit(cwd);
}

/** Stages and commits everything; does nothing when there is nothing new. */
/** Other workspaces whose commits the cloud doesn't have, and whether they can go up as they are. */
async function otherWorkspacesWaiting(cwd: string, current: string): Promise<{ name: string; ready: boolean }[]> {
  const out: { name: string; ready: boolean }[] = [];
  let names: string[] = [];
  try {
    names = (await git(["for-each-ref", "--format=%(refname:short)", "refs/heads"], cwd)).stdout.split("\n").filter(Boolean);
  } catch {
    return out;
  }
  const isAncestor = (a: string, b: string) =>
    git(["merge-base", "--is-ancestor", a, b], cwd).then(() => true, () => false);
  for (const name of names) {
    if (name === current || name === STORAGE_BRANCH) continue;
    const remote = `refs/remotes/origin/${name}`;
    if (!(await refExists(cwd, remote))) out.push({ name, ready: true });
    else if (!(await isAncestor(`refs/heads/${name}`, remote))) {
      out.push({ name, ready: await isAncestor(remote, `refs/heads/${name}`) });
    }
  }
  return out;
}

async function commitAll(cwd: string, message: string): Promise<void> {
  await git(["add", "-A"], cwd);
  // Held notes keep their committed (cloud) version until they are brought together.
  const workspace = await currentWorkspace(cwd);
  const held = workspace ? Object.keys(loadHeld(cwd, safeBranch(workspace))) : [];
  if (held.length > 0) await git(["reset", "-q", "HEAD", "--", ...held], cwd).catch(() => {});
  const { stdout } = await git(["diff", "--cached", "--name-only"], cwd);
  if (stdout.trim()) await git(["commit", "-q", "-m", String(message)], cwd);
}

// Held notes, in the same file as the app's backend: `.git/noetic/held-<workspace>.json`.
type HeldNote = { waiting: "conflict" | "update"; base: string | null; local?: string | null };

function heldFile(cwd: string, workspace: string): string {
  return path.join(cwd, ".git", "noetic", `held-${workspace}.json`);
}

function loadHeld(cwd: string, workspace: string): Record<string, HeldNote> {
  try {
    return JSON.parse(fs.readFileSync(heldFile(cwd, workspace), "utf-8"));
  } catch {
    return {};
  }
}

function saveHeld(cwd: string, workspace: string, held: Record<string, HeldNote>): void {
  const file = heldFile(cwd, workspace);
  if (Object.keys(held).length === 0) return fs.rmSync(file, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(held, null, 2));
}

/** A path from git or a request, refused if it would leave the notes folder. */
function vaultRelative(cwd: string, p: string): string {
  const full = path.resolve(cwd, p);
  const rel = path.relative(cwd, full);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.split(path.sep)[0] === ".git") {
    throw new Error("That file is outside the notes folder.");
  }
  return rel.split(path.sep).join("/");
}

function readDisk(cwd: string, p: string): string | null {
  try {
    return fs.readFileSync(path.join(cwd, p), "utf-8");
  } catch {
    return null;
  }
}

function writeDisk(cwd: string, p: string, text: string | null): void {
  const full = path.join(cwd, vaultRelative(cwd, p));
  if (text === null) return fs.rmSync(full, { force: true });
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, "utf-8");
}

async function headText(cwd: string, p: string): Promise<string | null> {
  try {
    return (await git(["show", `HEAD:${p}`], cwd)).stdout;
  } catch {
    return null;
  }
}

async function headId(cwd: string, p: string): Promise<string> {
  try {
    return (await git(["rev-parse", `HEAD:${p}`], cwd)).stdout.trim();
  } catch {
    return "";
  }
}

/** Lets go of conflicts where both versions have become the same. */
async function settleHeld(cwd: string, workspace: string): Promise<void> {
  const held = loadHeld(cwd, workspace);
  for (const p of Object.keys(held)) {
    if (readDisk(cwd, p) === (await headText(cwd, p))) delete held[p];
  }
  saveHeld(cwd, workspace, held);
}

async function conflictFiles(cwd: string, workspace: string): Promise<any[]> {
  const held = loadHeld(cwd, workspace);
  const out: any[] = [];
  for (const [p, note] of Object.entries(held)) {
    if (note.waiting !== "conflict") continue;
    const local = readDisk(cwd, p);
    const remote = await headText(cwd, p);
    const base = note.base ?? "";
    out.push({
      path: p,
      base_content: base,
      local_content: local ?? "",
      remote_content: remote ?? "",
      local_deleted: local === null,
      remote_deleted: remote === null,
      remote_id: await headId(cwd, p),
      hunks: [{ id: `hunk_${p}`, base_lines: base, local_lines: local ?? "", remote_lines: remote ?? "" }],
    });
  }
  return out;
}

/**
 * Merges the cloud copy into the workspace with git's line merge. A note changed in the same
 * lines on both is held: the merge takes the cloud version and this device's stays on disk. A note
 * deleted on one side and changed on the other is kept. Returns notices for the user.
 */
async function mergeWorkspace(cwd: string, workspace: string, theirs: string): Promise<string[]> {
  const notices: string[] = [];
  try {
    await git(["merge", "--no-edit", theirs], cwd);
    return notices;
  } catch (e) {
    const { stdout } = await git(["diff", "--name-only", "--diff-filter=U", "-z"], cwd);
    const paths = stdout.split("\0").filter(Boolean);
    if (paths.length === 0) {
      await git(["merge", "--abort"], cwd).catch(() => {});
      throw e;
    }
    const stage = async (n: number, p: string) => {
      try {
        return (await git(["show", `:${n}:${p}`], cwd)).stdout;
      } catch {
        return null;
      }
    };
    const held = loadHeld(cwd, workspace);
    const keepOnDisk: [string, string][] = [];
    for (const p of paths) {
      const [base, local, remote] = await Promise.all([stage(1, p), stage(2, p), stage(3, p)]);
      if (local === null || remote === null) {
        notices.push(`"${p.replace(/\.md$/, "")}" was deleted on one device and changed on another, so it was kept.`);
        writeDisk(cwd, p, local ?? remote);
        await git(["add", "--", p], cwd);
        continue;
      }
      held[p] = { waiting: "conflict", base };
      keepOnDisk.push([p, local]);
      writeDisk(cwd, p, remote);
      await git(["add", "--", p], cwd);
    }
    saveHeld(cwd, workspace, held);
    await git(["commit", "-q", "--no-edit"], cwd);
    for (const [p, local] of keepOnDisk) writeDisk(cwd, p, local);
    return notices;
  }
}

/** Commits the open workspace before another is opened, and uploads it when possible. */
async function saveBeforeLeaving(cwd: string, workspace: string): Promise<void> {
  // Held notes aren't committed, so this device's versions are kept aside until it comes back.
  const held = loadHeld(cwd, safeBranch(workspace));
  for (const p of Object.keys(held)) held[p].local = readDisk(cwd, p);
  saveHeld(cwd, safeBranch(workspace), held);
  const status = await getGitStatus(cwd);
  if (status.dirty_count > 0) {
    await commitAll(cwd, `Saved before leaving workspace: ${new Date().toISOString()}`);
    try {
      await git(["push", "-u", "origin", safeBranch(workspace)], cwd);
    } catch {}
  }
  await cleanUpRoughNotes(cwd, workspace);
}

function hasNotes(dir: string): boolean {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name.startsWith(".")) continue;
    if (item.isDirectory() ? hasNotes(path.join(dir, item.name)) : /\.(md|canvas)$/.test(item.name)) return true;
  }
  return false;
}

/** Empty folders aren't part of a save, so they would otherwise follow the user between workspaces. */
function removeEmptyFolders(dir: string): boolean {
  let empty = true;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory() && item.name !== ".git" && removeEmptyFolders(full)) fs.rmdirSync(full);
    else empty = false;
  }
  return empty;
}

async function getGitStatus(vaultPath: string) {
  let dirtyCount = 0;
  const fileStatuses: any[] = [];

  try {
    const { stdout: statusOut } = await execAsync("git status --porcelain=v1", { cwd: vaultPath });
    const lines = statusOut.split("\n").filter((l) => l.trim().length > 0);
    for (const line of lines) {
      const code = line.substring(0, 2);
      const filePath = line.substring(3).trim().replace(/\\/g, "/");
      const isUntracked = code.includes("?");
      const isModified = !isUntracked;
      fileStatuses.push({
        path: filePath,
        is_modified: isModified,
        is_untracked: isUntracked,
        has_remote_update: false,
        not_uploaded: true,
      });
      dirtyCount++;
    }
  } catch (e) {
    console.error("git status failed:", e);
  }

  const branchName = (await currentWorkspace(vaultPath)) ?? "";
  // Held notes differ from what is committed on purpose; they are marked, not counted as edits.
  const held = branchName ? loadHeld(vaultPath, safeBranch(branchName)) : {};
  for (let i = fileStatuses.length - 1; i >= 0; i--) {
    if (held[fileStatuses[i].path]) {
      fileStatuses.splice(i, 1);
      dirtyCount--;
    }
  }
  const upstream = branchName ? `refs/remotes/origin/${branchName}` : "";
  const hasUpstream = Boolean(upstream) && (await refExists(vaultPath, upstream));

  let aheadCount = 0;
  let behindCount = 0;
  try {
    if (hasUpstream) {
      const { stdout: revCount } = await git(["rev-list", "--count", "--left-right", `HEAD...${upstream}`], vaultPath);
      const [ahead, behind] = revCount.trim().split(/\s+/).map((n) => parseInt(n, 10) || 0);
      aheadCount = ahead;
      behindCount = behind;
    } else if (branchName) {
      // Not uploaded yet: every save on it is waiting.
      const { stdout } = await git(["rev-list", "--count", "HEAD"], vaultPath);
      aheadCount = parseInt(stdout.trim(), 10) || 0;
    }
  } catch {}

  // Check diff against the cloud copy
  if (behindCount > 0) {
    try {
      const { stdout: diffFiles } = await git(["diff", "--name-only", `HEAD...${upstream}`], vaultPath);
      const changed = diffFiles.split("\n").map((s) => s.trim().replace(/\\/g, "/")).filter(Boolean);
      for (const p of changed) {
        const existing = fileStatuses.find((f) => f.path === p);
        if (existing) {
          existing.has_remote_update = true;
        } else {
          fileStatuses.push({
            path: p,
            is_modified: false,
            is_untracked: false,
            has_remote_update: true,
            not_uploaded: false,
          });
        }
      }
    } catch {}
  }

  // Committed here, but not in the cloud copy yet.
  if (aheadCount > 0) {
    try {
      const { stdout } = hasUpstream
        ? await git(["diff", "--name-only", `${upstream}...HEAD`], vaultPath)
        : await git(["ls-tree", "-r", "--name-only", "HEAD"], vaultPath);
      for (const p of stdout.split("\n").map((s) => s.trim()).filter(Boolean)) {
        const existing = fileStatuses.find((f) => f.path === p);
        if (existing) existing.not_uploaded = true;
        else fileStatuses.push({ path: p, is_modified: false, is_untracked: false, has_remote_update: false, not_uploaded: true });
      }
    } catch {}
  }

  for (const [p, note] of Object.entries(held)) {
    const existing = fileStatuses.find((f) => f.path === p);
    const marks = { not_uploaded: false, conflict: note.waiting === "conflict", update_waiting: note.waiting === "update" };
    if (existing) Object.assign(existing, marks);
    else fileStatuses.push({ path: p, is_modified: false, is_untracked: false, has_remote_update: false, ...marks });
  }
  for (const f of fileStatuses) {
    f.conflict ??= false;
    f.update_waiting ??= false;
    f.merged = false;
  }

  let remoteUrl: string | null = null;
  try {
    const { stdout: rUrl } = await execAsync("git remote get-url origin", { cwd: vaultPath });
    remoteUrl = rUrl.trim() || null;
  } catch {}

  let state = "CleanSynced";
  if (behindCount > 0) {
    state = dirtyCount > 0 ? "DirtyBehind" : "CleanBehind";
  } else if (aheadCount > 0) {
    state = "AheadOffline";
  } else if (dirtyCount > 0) {
    state = "DirtySynced";
  } else {
    state = "CleanSynced";
  }

  return {
    state,
    dirty_count: dirtyCount,
    behind_count: behindCount,
    ahead_count: aheadCount,
    has_conflict: Object.values(held).some((n) => n.waiting === "conflict"),
    other_workspaces_not_uploaded: (await otherWorkspacesWaiting(vaultPath, branchName)).map((w) => w.name),
    branch: branchName,
    remote_name: remoteUrl ? "origin" : null,
    remote_url: remoteUrl,
    files: fileStatuses,
    last_synced_at: new Date().toLocaleTimeString(),
  };
}

// ---------------------------------------------------------------------------
// Rough notes (src-tauri/src/rough_notes.rs): a local inbox per workspace that never syncs.
// ---------------------------------------------------------------------------

const INBOX_DIR = ".noetic/inbox";
const INBOX_EXCLUDE = "/.noetic/inbox/";

/** Same as `inbox_folder` in rough_notes.rs and `inboxFolder` in src/utils/roughNotes.ts. */
function inboxFolder(workspace: string): string {
  const cleaned = workspace.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+|\.+$/g, "");
  return cleaned || "_local";
}

function ensureInboxExcluded(cwd: string): void {
  const gitDir = path.join(cwd, ".git");
  if (!fs.existsSync(gitDir)) return;
  const file = path.join(gitDir, "info", "exclude");
  let text = "";
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {}
  if (text.split(/\r?\n/).some((l) => l.trim() === INBOX_EXCLUDE)) return;
  if (text && !text.endsWith("\n")) text += "\n";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${text}# Noetic: rough notes stay on this device\n${INBOX_EXCLUDE}\n`);
}

function listRoughNotes(cwd: string, workspace: string) {
  ensureInboxExcluded(cwd);
  const dir = path.join(cwd, INBOX_DIR, inboxFolder(workspace));
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".md"))
    .sort()
    .map((n) => {
      const full = path.join(dir, n);
      return {
        path: path.relative(cwd, full).split(path.sep).join("/"),
        content: fs.readFileSync(full, "utf-8"),
        modified_ms: Math.round(fs.statSync(full).mtimeMs),
      };
    });
}

function roughFields(text: string): { fields: [string, string][]; body: string } | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return null;
  const fields = m[1]
    .split(/\r?\n/)
    .map((l) => l.indexOf(":") >= 0 ? ([l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()] as [string, string]) : null)
    .filter((f): f is [string, string] => f !== null);
  return { fields, body: text.slice(m[0].length) };
}

/** After a sync: deletes filed rough notes whose changes are in the cloud as they are here. */
async function cleanUpRoughNotes(cwd: string, workspace: string): Promise<void> {
  const held = loadHeld(cwd, safeBranch(workspace));
  const blob = async (ref: string, p: string) => (await git(["rev-parse", "--verify", "-q", `${ref}:${p}`], cwd).catch(() => ({ stdout: "" }))).stdout.trim();
  for (const note of listRoughNotes(cwd, workspace)) {
    const parsed = roughFields(note.content);
    if (!parsed) continue;
    const get = (k: string) => parsed.fields.find(([key]) => key === k)?.[1];
    if (get("status") !== "filed") continue;
    let changed: string[] = [];
    try {
      changed = JSON.parse(get("changed") ?? "[]");
    } catch {}
    let missing = false;
    let uploaded = changed.length > 0;
    for (const p of changed) {
      let rel: string;
      try {
        rel = vaultRelative(cwd, p);
      } catch {
        missing = true;
        continue;
      }
      if (!fs.existsSync(path.join(cwd, rel))) {
        missing = true;
        continue;
      }
      const { stdout } = await git(["status", "--porcelain", "--", rel], cwd);
      const head = await blob("HEAD", rel);
      if (held[rel] || stdout.trim() || !head || head !== (await blob(`origin/${safeBranch(workspace)}`, rel))) uploaded = false;
    }
    const full = path.join(cwd, note.path);
    if (!missing && uploaded) {
      fs.rmSync(full, { force: true });
      continue;
    }
    const flag = missing ? "missing" : undefined;
    if (get("flag") !== flag) {
      const fields = parsed.fields.filter(([k]) => k !== "flag");
      if (flag) fields.push(["flag", flag]);
      fs.writeFileSync(full, `---\n${fields.map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${parsed.body}`);
    }
  }
}
