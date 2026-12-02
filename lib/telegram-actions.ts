import { timingSafeEqual } from "node:crypto";
import { decideJob } from "./decisions";
import { verifyReviewCallback } from "./review-token";
import { readMetadata, updateMetadata } from "./store";
export interface TelegramUpdate {
  update_id: number;
  callback_query?: {id: string; data?: string; from: {id: number}; message?: {message_id: number; chat: {id: number; type?: string}}};
}
export function validTelegramSecret(supplied: string | null) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  return !!expected && !!supplied && Buffer.byteLength(supplied) === Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}
export function authorizedTelegramUser(update: TelegramUpdate) {
  const query = update.callback_query;
  if (!query?.message || String(query.message.chat.id) !== process.env.TELEGRAM_CHAT_ID) return false;
  const allowed = (process.env.TELEGRAM_APPROVER_USER_IDS || "").split(",").map(item => item.trim()).filter(Boolean);
  return allowed.length ? allowed.includes(String(query.from.id)) : query.message.chat.type === "private" && String(query.from.id) === process.env.TELEGRAM_CHAT_ID;
}
async function telegramCall(method: string, body: object) {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body), signal: AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error("Telegram request failed");
  const result = await response.json();
  if (!result.ok) throw new Error("Telegram request failed");
  return result;
}
export async function processTelegramUpdate(update: TelegramUpdate) {
  const query = update.callback_query;
  if (!query) return {handled: false};
  let responseText = "This review link is unavailable.";
  let handled = false;
  try {
    if (!authorizedTelegramUser(update)) throw new Error("You are not authorized to approve this article.");
    const value = query.data || "";
    const [, id] = value.split(":");
    const result = await decideJob(id, {action: value[0] === "a" ? "approve" : "reject"}, `telegram:${query.from.id}`, (job, project) => {
      if (!verifyReviewCallback(value, job, project)) throw new Error("This review is outdated. Request a fresh review from the dashboard.");
      if (job.publication.status === "rejected") throw new Error("This draft has been rejected. Request a new review first.");
    });
    responseText = result.error || result.message;
    handled = !result.error;
    if (handled) await telegramCall("editMessageReplyMarkup", {chat_id: query.message!.chat.id, message_id: query.message!.message_id, reply_markup: {inline_keyboard: []}}).catch(() => undefined);
  } catch (error) {responseText = error instanceof Error ? error.message : responseText;}
  await telegramCall("answerCallbackQuery", {callback_query_id: query.id, text: responseText.slice(0,200), show_alert: true}).catch(() => undefined);
  return {handled, message: responseText};
}
export async function pollTelegram() {
  if (process.env.TELEGRAM_MODE === "webhook" || process.env.ENABLE_TELEGRAM_DELIVERY !== "true" || !process.env.TELEGRAM_BOT_TOKEN) return;
  const meta = await readMetadata();
  const response = await telegramCall("getUpdates", {offset: meta.telegramOffset || 0, timeout: 0, limit: 25, allowed_updates: ["callback_query"]});
  for (const update of response.result as TelegramUpdate[]) {
    await processTelegramUpdate(update);
    await updateMetadata({telegramOffset: update.update_id + 1});
  }
}
