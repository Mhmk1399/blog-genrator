import { editorialPrompt, keywordReport } from "./editorial";
import {siteArticlePrompt} from "./site-intelligence";
import { fillImageSet } from "./image-plan";
import { generateOutline, invalidateAfter, scoreEditorial, STAGES } from "./engine";
import { LocalGenerationProvider, type GenerationProvider } from "./providers";
import type { GenerationJob, ProjectProfile, StageName } from "./types";

export async function advanceJob(job: GenerationJob, project: ProjectProfile, stage: StageName, action: "approve" | "regenerate", provider: GenerationProvider = new LocalGenerationProvider(), checkpoint?: (job: GenerationJob) => Promise<void>) {
  if (["scheduled", "published"].includes(job.publication.runStatus || "")) throw new Error("Delivered articles are locked. Create a new draft for revisions.");
  const variables: Record<string, string> = { topic: job.topic, brand: project.brand, audience: project.audience, language: project.language, siteUrl: project.siteUrl };
  const render = (value: string) => value.replace(/\{\{(topic|brand|audience|language|siteUrl)\}\}/g, (_, key: string) => variables[key]);
  project = {
    ...project,
    systemPrompt: render(project.systemPrompt || ""),
    articlePrompt: render(project.articlePrompt || "") + (job.editorial ? "\n" + editorialPrompt(project, job.editorial) : "")+siteArticlePrompt(job),
    imageStyle: [render(project.imageStyle || ""), job.imagePrompt && render(job.imagePrompt)].filter(Boolean).join("\n").slice(0, 3500),
  };
  if (!STAGES.includes(stage)) throw new Error("Unknown stage");
  const state = job.stages[stage];
  if (action === "regenerate") {
    const index = STAGES.indexOf(stage);
    if (index > 0 && job.stages[STAGES[index - 1]].status !== "approved") throw new Error(`Approve ${STAGES[index - 1]} before regenerating ${stage}`);
    state.revision += 1;
    state.status = "pending";
    invalidateAfter(job, stage);
    if (stage === "outline") {job.outline = provider.generateOutline ? await provider.generateOutline(project, job.topic) : generateOutline(project, job.topic, state.revision); job.outlineProvider = provider.name;}
    if (stage === "content") Object.assign(job, await provider.generateContent(project, job.topic, job.outline));
    if (stage === "image") {job.images = []; await fillImageSet(job, project, provider, state.revision, checkpoint ? () => checkpoint(job) : undefined);}
    if (stage === "review") {job.score = scoreEditorial(job); job.keywordReport = keywordReport(project, job);}
    job.currentStage = stage;
    delete job.error;
    job.updatedAt = new Date().toISOString();
    return job;
  }

  if (state.status !== "pending") throw new Error(`Stage ${stage} is not awaiting approval`);
  state.status = "approved";
  if (stage === "outline") {
    Object.assign(job, await provider.generateContent(project, job.topic, job.outline));
    job.stages.content = { status: "pending", revision: Math.max(1, job.stages.content.revision) };
    job.currentStage = "content";
  } else if (stage === "content") {
    await fillImageSet(job, project, provider, Math.max(1, job.stages.image.revision), checkpoint ? () => checkpoint(job) : undefined);
    job.stages.image = { status: "pending", revision: Math.max(1, job.stages.image.revision) };
    job.currentStage = "image";
  } else if (stage === "image") {
    job.score = scoreEditorial(job);
    job.keywordReport = keywordReport(project, job);
    job.stages.review = { status: "pending", revision: Math.max(1, job.stages.review.revision) };
    job.currentStage = "review";
  } else {
    job.outcome = "draft";
  }
  if (job.outcome === "failed") job.outcome = "review_required";
  delete job.error;
  job.updatedAt = new Date().toISOString();
  return job;
}
