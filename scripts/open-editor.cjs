const { randomBytes } = require("node:crypto");
const { spawn, execFile } = require("node:child_process");
const { loadEnvConfig } = require("@next/env");

if (process.platform !== "darwin") throw new Error("This local launcher uses the macOS browser opener.");
loadEnvConfig(process.cwd(), true);

const port = process.env.BLOG_EDITOR_PORT || "3250";
if (!/^\d{2,5}$/.test(port) || Number(port)<1024 || Number(port)>65535) throw new Error("Choose a local editor port between 1024 and 65535.");
const origin = "http://localhost:" + port;
const openCode = randomBytes(32).toString("base64url");
const configuredUrl = process.env.APP_URL || "";
const usePublicUrl = /^https:\/\//.test(configuredUrl) && !/localhost|127\.0\.0\.1/.test(configuredUrl);
const editorEnv = {
    ...process.env,
    APP_URL: usePublicUrl ? configuredUrl : origin,
    BLOG_LOCAL_ORIGIN: origin,
    BLOG_LOCAL_OPEN_CODE: openCode,
    BLOG_LOCAL_AUTO_LOGIN: "true",
    BLOG_LOCAL_SESSION_SECRET: randomBytes(32).toString("base64url"),
    PREVIEW_SIGNING_SECRET: process.env.PREVIEW_SIGNING_SECRET || randomBytes(32).toString("base64url"),
};
const server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "-H", "127.0.0.1", "-p", port], {stdio: "inherit", env: editorEnv});
const worker = spawn(process.execPath, ["--import", "tsx", "scripts/worker.ts"], {stdio: "inherit", env: editorEnv});
worker.once("error", () => console.error("The schedule worker could not start. Run npm run worker separately."));
server.once("error", () => { console.error("Could not start the local editor."); process.exitCode = 1; });
server.once("exit", (code) => { clearInterval(poll); worker.kill(); process.exitCode = code || 0; });
let checking = false;
const poll = setInterval(async () => {
  if (checking) return;
  checking = true;
  try {
    const response = await fetch(origin + "/api/local-session", { method: "OPTIONS", signal: AbortSignal.timeout(2000) });
    if (!response.ok) return;
    clearInterval(poll);
    execFile("/usr/bin/open", [origin + "/#open=" + openCode], (error) => {
      if (error) console.error("The browser could not open. Restart npm run editor to try again.");
    });
  } catch {
    // Wait for Next.js to start.
  } finally {
    checking = false;
  }
}, 1000);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { server.kill(signal); worker.kill(signal); });
