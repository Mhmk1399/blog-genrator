import { centralDatabase, usesMongo } from "./mongo";
import { newJob } from "./engine";
import { addDays, localDate } from "./cycle-time";
import { articleBrief } from "./editorial";
import { nextTopic } from "./generation-cycles";
import { readStore, updateStore, hydrateJobImages } from "./store";
import { completeDraft } from "./generation-runner";
import { generationProvider, type GenerationProvider } from "./providers";
import { sendTelegramReport } from "./telegram";
import type { ProjectProfile, StoreData } from "./types";
import type { TelegramUpdate } from "./telegram-actions";

type Call = (method: string, body: object) => Promise<unknown>;
const help = "برای ساخت مقاله /blog را بفرست، پروژه را انتخاب کن و موضوع بنویس؛ یا «خودکار» بفرست تا موضوع انتخاب شود.\n/projects فهرست پروژه‌ها\n/cancel لغو انتخاب\nمثال دستور مستقیم:\n/blog BeatMarketplace | راهنمای انتخاب بیت رپ\nمقاله پس از ساخت برای تأیید می‌آید؛ انتشار نیاز به تأیید دارد.";

export function queueTelegramDraft(data: StoreData, projectId: string, topic: string, updateId: number) {
  const deliveryId = `telegram:${updateId}`;
  const existing = data.jobs.find(job => job.deliveryId === deliveryId);
  if (existing) return existing;
  const project = data.projects.find(project => project.id === projectId);
  if (!project) throw new Error("پروژه پیدا نشد. دوباره /blog را بفرست.");
  if (!project.telegramEnabled) throw new Error("ابتدا ارسال تلگرام را در تنظیمات این پروژه روشن کن.");
  if (data.jobs.some(job => job.projectId === projectId && (job.outcome === "generating" || job.telegramQueued || job.generationQueued))) throw new Error("این پروژه یک مقاله در صف یا در حال ساخت دارد. منتظر پایان آن بمان.");
  const automatic = !topic || /^(auto|خودکار)$/i.test(topic.trim());
  const selected = automatic && !project.siteIntelligence?.enabled ? nextTopic(project, data.jobs) : undefined;
  if (automatic && !project.siteIntelligence?.enabled && !selected) throw new Error("موضوعی وارد کن یا بررسی هوشمند سایت و کلمات کلیدی پروژه را تنظیم کن.");
  const value = automatic ? selected?.topic || `AI-selected article for ${project.brand}` : topic.trim();
  if (!value || value.length > 500) throw new Error("موضوع باید بین ۱ تا ۵۰۰ کاراکتر باشد.");
  const date = addDays(localDate(new Date(), project.publicationTimezone), Math.max(1, project.generationCycle?.leadDays ?? 1));
  const job = newJob(project, value, date, deliveryId);
  job.automaticTopic = automatic && !!project.siteIntelligence?.enabled;
  job.useOpenAI = true;
  job.telegramQueued = true;
  job.editorial = articleBrief(project, value, selected ? {primaryKeyword: selected.cluster.primary, secondaryKeywords: selected.cluster.secondary, pillarIds: selected.cluster.pillarIds} : {});
  data.jobs.push(job);
  return job;
}

export async function processTelegramDraftCommand(update: TelegramUpdate, call: Call, dependencies = {read: () => readStore({hydrateImages: false}), mutate: updateStore}) {
  const message = update.message;
  const callback = update.callback_query;
  const text = message?.text?.trim() || "";
  if (callback && !callback.data?.startsWith("draft:")) return false;
  if (!message && !callback) return false;
  const userId = String(message?.from?.id ?? callback!.from.id);
  const chatId = message?.chat.id ?? callback!.message!.chat.id;
  const sessionKey = `${chatId}:${userId}`;
  const reply = (text: string, extra = {}) => call("sendMessage", {chat_id: chatId, text, ...extra});
  const command = text.match(/^\/(\w+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  if (callback) {
    const projectId = callback.data!.slice(6);
    const name = await dependencies.mutate(data => {
      const project = data.projects.find(project => project.id === projectId);
      if (!project) return undefined;
      data.meta ||= {};
      data.meta.telegramDraftSessions = {...data.meta.telegramDraftSessions, [sessionKey]: {projectId, expiresAt: Date.now() + 30 * 60_000}};
      return project.name;
    }, {hydrateImages: false});
    await call("answerCallbackQuery", {callback_query_id: callback.id, text: name ? "موضوع مقاله را بفرست" : "پروژه پیدا نشد"});
    await reply(name ? `پروژه: ${name}\nموضوع مقاله را بنویس یا «خودکار» بفرست.\nبرای لغو /cancel را بفرست.` : "دوباره /blog را بفرست.");
    return true;
  }
  if (command && ["start", "help"].includes(command[1])) {await reply(help); return true;}
  if (command?.[1] === "cancel") {
    await dependencies.mutate(data => {if (data.meta?.telegramDraftSessions) delete data.meta.telegramDraftSessions[sessionKey];}, {hydrateImages: false});
    await reply("انتخاب پروژه لغو شد."); return true;
  }
  if (command && !["blog", "projects"].includes(command[1])) {await reply(help); return true;}
  const data = await dependencies.read();
  if (command && (!command[2] || command[1] === "projects")) {
    if (!data.projects.length) {await reply("ابتدا پروژه را از داشبورد اضافه کن."); return true;}
    await reply("پروژهٔ مقاله را انتخاب کن:", {reply_markup: {inline_keyboard: data.projects.map(project => [{text: project.name.slice(0, 60), callback_data: `draft:${project.id}`}])}});
    return true;
  }
  let projectId: string | undefined, topic = text;
  if (command) {
    const [identifier, ...parts] = command[2].split("|");
    const matches = data.projects.filter(project => [project.id, project.name].some(value => value.toLocaleLowerCase() === identifier.trim().toLocaleLowerCase()));
    if (matches.length !== 1) {await reply("نام پروژه پیدا نشد یا تکراری است. با /blog پروژه را انتخاب کن."); return true;}
    projectId = matches[0].id; topic = parts.join("|").trim();
  } else {
    const session = data.meta?.telegramDraftSessions?.[sessionKey];
    if (session && session.expiresAt > Date.now()) projectId = session.projectId;
    if (!projectId || !text) {if (text) await reply(help); return false;}
  }
  if (!process.env.OPENAI_API_KEY) {await reply("کلید OpenAI سرویس تنظیم نشده است."); return true;}
  try {
    const job = await dependencies.mutate(data => {
      const job = queueTelegramDraft(data, projectId!, topic, update.update_id);
      if (data.meta?.telegramDraftSessions) delete data.meta.telegramDraftSessions[sessionKey];
      return job;
    }, {hydrateImages: false});
    await reply(`درخواست ساخت ذخیره شد.\nموضوع: ${job.automaticTopic ? "انتخاب خودکار بر اساس سایت" : job.topic}\nزمان پیشنهادی انتشار: ${job.publication.requestedDate}
مقاله و تصاویر پس از آماده‌شدن برای تأیید ارسال می‌شوند.`);
  } catch (error) {await reply(error instanceof Error ? error.message : "ثبت درخواست انجام نشد. دوباره تلاش کن.");}
  return true;
}

export async function runDraftQueue(dependencies: {providerFor?: (project: ProjectProfile) => GenerationProvider; report?: typeof sendTelegramReport; notify?: (text: string) => Promise<unknown>} = {}) {
  const queued = usesMongo() ? await (await centralDatabase()).collection("jobs").findOne({$or: [{telegramQueued: true}, {generationQueued: true}]}, {projection: {_id: 1}}) : (await readStore({hydrateImages: false})).jobs.some(job => job.telegramQueued || job.generationQueued);
  if (!queued) return;
  const reserved = await updateStore(data => {
    const job = data.jobs.find(job => (job.telegramQueued || job.generationQueued) && !data.jobs.some(other => other.id !== job.id && other.projectId === job.projectId && other.outcome === "generating" && !other.generationQueued && !other.telegramQueued));
    if (!job) return null;
    job.telegramQueued = false; job.generationQueued = false;
    const project = data.projects.find(project => project.id === job.projectId);
    if (!project) {job.outcome = "failed"; job.error = "Project no longer exists"; return null;}
    job.outcome = "generating"; job.updatedAt = new Date().toISOString();
    return {job: structuredClone(job), project: structuredClone(project)};
  }, {hydrateImages: false});
  if (!reserved) return;
  const {job, project} = reserved;
  const checkpoint = async () => {await updateStore(data => {const index = data.jobs.findIndex(item => item.id === job.id); if (index >= 0) data.jobs[index] = structuredClone(job);}, {hydrateImages: false});};
  try {
    await hydrateJobImages(job);
    await completeDraft(job, project, dependencies.providerFor?.(project) || generationProvider(project, job.useOpenAI), checkpoint);
    try {job.telegram = await (dependencies.report || sendTelegramReport)(project, job);}
    catch {job.telegram = {status: "failed", detail: "The draft is saved; request a fresh Telegram review from the dashboard."};}
    await checkpoint();
  } catch {
    job.outcome = "failed"; job.error = "Draft generation failed. Review the saved stages in the dashboard before retrying.";
    job.updatedAt = new Date().toISOString(); await checkpoint();
    await dependencies.notify?.(`ساخت مقاله برای ${project.name} متوقف شد. مراحل ذخیره شده‌اند؛ جزئیات را در داشبورد بررسی کن.`).catch(() => undefined);
  }
}
