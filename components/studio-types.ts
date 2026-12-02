import type { GenerationJob, ProjectProfile } from "@/lib/types";

export interface KeywordCluster {id:string; primary:string; secondary:string[]; intent:"informational"|"commercial"|"comparison"|"transactional"; pillarIds:string[]; topics:string[]}
export interface PillarPage {id:string; title:string; url:string; anchorText:string; keywords:string[]}
export interface EditorialSettings {wordCountMin:number; wordCountMax:number; imageCount:number; keywords:KeywordCluster[]; pillars:PillarPage[]}
export interface GenerationCycle {enabled:boolean; postsPerWeek:1|2; weekdays:number[]; generationTime:string; leadDays:number; nextRunAt?:string; lastRunAt?:string; lastJobId?:string; lastError?:string}
export interface ArticleEditorial {primaryKeyword:string; secondaryKeywords:string[]; pillarIds:string[]; targetWordCountMin:number; targetWordCountMax:number; imageCount:number}
export interface KeywordMetric {keyword:string; count:number; density:number}
export interface KeywordReport {wordCount:number; primary:KeywordMetric & {inTitle:boolean; inIntroduction:boolean; inHeadings:boolean}; secondary:KeywordMetric[]; internalLinks:Array<{url:string; anchor:string; pillarId?:string}>; missingPillars:string[]; warnings:string[]}
export interface StudioProject extends Omit<ProjectProfile, "publisher"|"editorial"|"generationCycle"|"connection"|"storage"> {
  editorial?:EditorialSettings;
  generationCycle?:GenerationCycle;
  publisher: { adapter: string; enabled: boolean; destination: string };
  connectionConfigured?: boolean;
  connection?: { databaseName?: string; collectionName?: string; mediaStorage?: "s3" | "mongodb"; localResearchAllowed?: boolean };
  storageConfigured?: boolean;
  storage?: {endpoint?:string;bucket:string;region:string;keyPrefix:string;forcePathStyle:boolean;mode:"proxy"|"public";publicBase?:string;accessKeyConfigured:boolean;secretKeyConfigured:boolean};
}
export interface StudioArticle extends Omit<GenerationJob, "publication" | "outcome" | "blog" | "editorial" | "keywordReport"> {
  editorial?:ArticleEditorial;
  keywordReport?:KeywordReport;
  outcome: string;
  blog?: unknown;
  publication: {
    requestedDate: string; requestedTime?: string; status: string; runStatus?: string;
    scheduledFor?: string; publicUrl?: string; externalId?: string; approvedAt?: string;
    approvedBy?: string; rejectedAt?: string; active: boolean;
  };
}
export type ArticleSummary = Omit<StudioArticle, "images" | "articleHtml"> & { imageCount?: number };
export interface Integrations {
  database: { configured: boolean; kind: string; name: string };
  openai: { configured: boolean; provider: string };
  telegram: { configured: boolean; enabled: boolean; mode: string };
  runner: { enabled: boolean };
  workerHeartbeat?: string;
  workerError?: string;
  appUrl: string;
}
export interface DashboardData { projects: StudioProject[]; jobs: ArticleSummary[]; integrations: Integrations }
export type StudioApi = <T>(path: string, init?: RequestInit) => Promise<T>;

export const stateLabels: Record<string, string> = {
  review: "In review", draft: "Draft", scheduled: "Scheduled", published: "Published",
  failed: "Needs attention", rejected: "Rejected", generating: "Writing", simulation: "Simulation",
};
export function articleState(job: Pick<StudioArticle, "outcome" | "publication" | "stages">) {
  if (job.publication.runStatus === "published") return "published";
  if (job.publication.runStatus === "mock-published") return "simulation";
  if (job.publication.runStatus === "scheduled") return "scheduled";
  if (job.publication.status === "rejected") return "rejected";
  if (job.outcome === "failed" || job.publication.runStatus === "failed") return "failed";
  if (job.outcome === "generating") return "generating";
  if (job.publication.status === "approved" && job.publication.scheduledFor) return "scheduled";
  return job.stages?.review?.status === "approved" ? "draft" : "review";
}
export function displayDate(value?: string, includeTime = false, timezone?: string) {
  if (!value) return "Not scheduled";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(timezone && value.length !== 10 ? { timeZone: timezone } : {}), ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(date);
}
export function siteHost(url: string) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } }
export function errorMessage(error: unknown) { return error instanceof Error ? error.message : "Something went wrong. Please try again."; }

export function publicationDate(value?: string, timezone = "UTC") {
  const empty = { date: "Not scheduled", month: "", day: "—", time: "", timezone };
  if (!value) return empty;
  if (value.length === 10) return { ...empty, date: displayDate(value), month: displayDate(value).split(" ")[1] || "", day: String(Number(value.slice(-2))) };
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return { ...empty, date: value };
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).map(part => [part.type, part.value]));
    return { date: `${parts.day} ${parts.month}`, month: parts.month, day: parts.day, time: `${parts.hour}:${parts.minute}`, timezone };
  } catch {
    return { ...empty, date: "Invalid project timezone" };
  }
}
