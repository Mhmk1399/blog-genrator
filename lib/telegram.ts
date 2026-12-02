import { reviewCallback } from "./review-token";
import type { GenerationJob, ProjectProfile } from "./types";
import { createPreviewToken } from "./preview-token";

type Fetcher = typeof fetch;

export async function sendTelegramReport(project: ProjectProfile, job: GenerationJob, fetcher: Fetcher = fetch) {
  if (!project.telegramEnabled) return { status: "not-requested" as const };
  if (process.env.ENABLE_TELEGRAM_DELIVERY !== "true") return { status: "unconfigured" as const, detail: "Telegram delivery is globally disabled." };
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { status: "unconfigured" as const, detail: "Telegram credentials are not configured." };
  if (!process.env.APP_URL || !process.env.PREVIEW_SIGNING_SECRET) return { status: "unconfigured" as const, detail: "Private preview link is not configured." };
  const origin = new URL(process.env.APP_URL);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
  const previewLink = `${origin.origin}/preview/${job.id}?token=${encodeURIComponent(createPreviewToken(job.id))}${local ? "\nThis link opens on the Mac running Blog Generator." : ""}`;
  const notes = job.score?.reasons.join(" ") || "Editorial review pending.";
  const report = job.keywordReport;
  const text = [
    "Private draft report: "+job.seo.title,
    "Project: "+project.name,
    "Editorial quality: "+(job.score?.total ?? "n/a")+"/100",
    ...(report ? ["Primary keyword: "+report.primary.keyword, "Exact phrase: "+report.primary.count+" uses · "+report.primary.density+"% of article words", "SEO review notes: "+(report.warnings.length?report.warnings.join(" "):"No automated editorial warnings.")] : []),
    "Images: "+job.images.length+" ("+job.images.filter(image=>image.role==="cover"||!image.role).length+" cover)",
    notes,
    "Requested publication date: "+(job.publication.requestedDate || "not set")+" "+(job.publication.requestedTime || project.publicationTime)+" ("+project.publicationTimezone+")",
    previewLink,
  ].join("\n");
  try {
    const message = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), link_preview_options: { is_disabled: true },
        reply_markup: {inline_keyboard: [
          ...(local ? [] : [[{text: "Read private preview", url: previewLink}]]),
          [{text: "Approve & schedule", callback_data: reviewCallback(job, project, "a")}, {text: "Reject", callback_data: reviewCallback(job, project, "r")}],
        ]},
      }),
    });
    if (!message.ok || (await message.json()).ok !== true) return { status: "failed" as const, detail: `Telegram message failed (${message.status}).` };
    for (const image of job.images) {
      const form = new FormData();
      form.set("chat_id", chatId);
      form.set("caption", ((image.role === "cover" || !image.role ? "Cover · " : "Article image · ") + image.alt).slice(0,1000));
      const bytes = image.encoding === "base64" ? Buffer.from(image.data, "base64") : image.data;
      form.set("document", new Blob([bytes], { type: image.mimeType }), image.filename);
      const response = await fetcher(`https://api.telegram.org/bot${token}/sendDocument`, { method: "POST", body: form, signal: AbortSignal.timeout(12000) });
      if (!response.ok || (await response.json()).ok !== true) return { status: "failed" as const, detail: `Telegram image report failed (${response.status}).` };
    }
  } catch {
    return { status: "failed" as const, detail: "Telegram network request failed." };
  }
  return { status: "sent" as const };
}
