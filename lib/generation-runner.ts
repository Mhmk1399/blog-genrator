import { imagePlan } from "./image-plan";
import { advanceJob } from "./workflow";
import { buildBlogDocument } from "./blog-document";
import {prepareSiteArticle,assertDistinctDraft} from "./site-intelligence";
import type { GenerationProvider } from "./providers";
import type { GenerationJob, ProjectProfile } from "./types";
export async function completeDraft(job: GenerationJob, project: ProjectProfile, provider: GenerationProvider, checkpoint: (job: GenerationJob)=>Promise<void>) {
  const save = async () => {job.updatedAt = new Date().toISOString(); await checkpoint(job);};
  if(job.stages.outline.status!=="approved")project=await prepareSiteArticle(job,project,provider,checkpoint);
  async function approve(stage: "outline" | "content" | "image") {
    const next = structuredClone(job);
    await advanceJob(next,project,stage,"approve",provider,async partial => {
      job.images = structuredClone(partial.images);
      await save();
    });
    Object.assign(job,next);
    await save();
  }
  if (job.stages.outline.status !== "approved") {
    if (provider.generateOutline && job.outlineProvider !== provider.name) {job.outline = await provider.generateOutline(project,job.topic); job.outlineProvider = provider.name; await save();}
    await approve("outline");
  }
  if (job.stages.content.status !== "approved") {
    await assertDistinctDraft(job,project);
    await approve("content");
  }
  if (job.stages.image.status !== "approved") {
    await approve("image");
  }
  job.outcome = job.stages.review.status === "approved" ? "draft" : "review_required";
  delete job.error;
  job.blog = buildBlogDocument(project,job);
  job.updatedAt = new Date().toISOString();
  await save();
  return job;
}

// Complete only the bookkeeping of an interrupted run. Never call an AI provider.
export function hasCompleteSavedDraft(job: GenerationJob) {
  return job.stages.outline.status === "approved" && job.stages.content.status === "approved" && !!job.articleHtml &&
    imagePlan(job).every(slot => job.images.some((image, index) =>
      ((image.role === slot.role && image.sectionId === slot.sectionId) || (!image.role && slot.role === "cover" && index === 0)) && !!(image.data || image.assetId)));
}
export async function finalizeSavedDraft(job: GenerationJob, project: ProjectProfile) {
  if (!hasCompleteSavedDraft(job)) throw new Error("This draft still has unfinished generation stages");
  const unavailable = async (): Promise<never> => {throw new Error("Recovery cannot generate new content or images");};
  return completeDraft(job, project, {name: "saved-draft-recovery", generateContent: unavailable, generateImage: unavailable}, async () => undefined);
}
