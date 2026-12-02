import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
async function main() {
  const {runDraftQueue} = await import("../lib/telegram-drafts");
  const {telegramCall, registerTelegramCommands} = await import("../lib/telegram-actions");
  const {pollTelegram} = await import("../lib/telegram-actions");
  const {runGenerationCycles, recoverStaleGenerations} = await import("../lib/generation-cycles");
  const {runDuePublications} = await import("../lib/decisions");
  const {updateMetadata} = await import("../lib/store");
  let stopped = false, writingHeartbeat = false;
  let workerError = "";
  let generationError = "";
  let generationTask: Promise<unknown> | undefined;
  let lastRecoveryCheck = 0;
  async function heartbeat() {
    if (writingHeartbeat) return;
    writingHeartbeat = true;
    try {await updateMetadata({workerHeartbeat: new Date().toISOString(), workerError});}
    catch {console.error("Central archive unavailable; worker will retry.");}
    finally {writingHeartbeat = false;}
  }
  process.on("SIGINT", () => {stopped = true;});
  process.on("SIGTERM", () => {stopped = true;});
  await registerTelegramCommands().catch(() => {console.error("Telegram command menu could not be updated; commands remain available by typing them.");});
  await heartbeat();
  const heartbeatTimer = setInterval(() => {void heartbeat();}, 10_000);
  console.log("Draft Studio worker started. Monitoring approvals and approved schedules.");
  try {
    while (!stopped) {
      if (Date.now() - lastRecoveryCheck > 60_000) {await recoverStaleGenerations(); lastRecoveryCheck = Date.now();}
      if (!generationTask) generationTask = runDraftQueue({notify: text => telegramCall("sendMessage", {chat_id: process.env.TELEGRAM_CHAT_ID, text})}).then(() => runGenerationCycles()).then(() => {generationError = "";}).catch(() => {generationError = "Automatic drafting could not check its queue. Check the central archive and integration settings.";}).finally(() => {generationTask = undefined;});
      const [telegram, publication] = await Promise.allSettled([pollTelegram(), runDuePublications()]);
      workerError = telegram.status === "rejected" ? "Telegram polling failed. Check bot credentials and ensure only one poller is running." : publication.status === "rejected" ? "Publication worker failed. Check the central and destination connections." : generationError;
      await heartbeat();
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  } finally {clearInterval(heartbeatTimer); if (generationTask) await generationTask;}
  process.exit(0);
}
void main().catch(() => {console.error("Worker could not start. Check database and integration configuration."); process.exitCode = 1;});
