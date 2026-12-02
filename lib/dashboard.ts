import { usesMongo, centralDatabaseName } from "./mongo";
import type { GenerationJob } from "./types";
export function jobSummary(job: GenerationJob) {
  const {images, articleHtml, blog,contentSources, ...summary} = job;
  void articleHtml; void blog;void contentSources;
  return {...summary, imageCount: images.length};
}
export function integrationStatus() {
  return {
    database: {configured: usesMongo(), kind: usesMongo() ? "MongoDB" : "Local file", name: usesMongo() ? centralDatabaseName() : "Local archive"},
    openai: {configured: !!process.env.OPENAI_API_KEY, provider: process.env.GENERATION_PROVIDER || "local"},
    telegram: {configured: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID), enabled: process.env.ENABLE_TELEGRAM_DELIVERY === "true", mode: process.env.TELEGRAM_MODE || "polling"},
    runner: {enabled: process.env.ENABLE_PUBLICATION_RUNNER === "true"},
    appUrl: process.env.APP_URL || "", workerHeartbeat: undefined as string | undefined,
  };
}

export async function readDashboard() {
  const {publicProject} = await import("./connections");
  if (!usesMongo()) {
    const {readStore} = await import("./store");
    const data = await readStore();
    return {projects: data.projects.map(publicProject), jobs: data.jobs.map(jobSummary).sort((a,b) => b.createdAt.localeCompare(a.createdAt)), meta: data.meta};
  }
  const {centralDatabase} = await import("./mongo");
  const db = await centralDatabase();
  const [projects, jobs, state] = await Promise.all([
    db.collection<import("./types").ProjectProfile>("projects").find({}, {projection: {_id: 0}}).toArray(),
    // Fetch dashboard rows without transferring image binaries or article HTML from the database.
    db.collection("jobs").aggregate([
      {$sort: {createdAt: -1}},
      {$addFields: {imageCount: {$size: {$ifNull: ["$images", []]}}}},
      {$project: {_id: 0, images: 0, articleHtml: 0, blog: 0,contentSources:0}},
    ]).toArray(),
    db.collection<{_id: string; meta?: import("./types").StoreData["meta"]}>("system").findOne({_id: "state"}),
  ]);
  return {projects: projects.map(publicProject), jobs, meta: state?.meta};
}
