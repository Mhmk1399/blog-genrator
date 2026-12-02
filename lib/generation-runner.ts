import { advanceJob } from "./workflow";
import { buildBlogDocument } from "./blog-document";
import {prepareSiteArticle,assertDistinctDraft} from "./site-intelligence";
import type { GenerationProvider } from "./providers";
import type { GenerationJob, ProjectProfile } from "./types";
export async function completeDraft(job: GenerationJob, project: ProjectProfile, provider: GenerationProvider, checkpoint: (job: GenerationJob)=>Promise<void>) {
  if(job.stages.outline.status!=="approved")project=await prepareSiteArticle(job,project,provider,checkpoint);
  async function approve(stage: "outline" | "content" | "image") {
    const next = structuredClone(job);
    await advanceJob(next,project,stage,"approve",provider,async partial => {
      job.images = structuredClone(partial.images);
      await checkpoint(job);
    });
    Object.assign(job,next);
    await checkpoint(job);
  }
  if (job.stages.outline.status !== "approved") {
    if (provider.generateOutline && job.outlineProvider !== provider.name) {job.outline = await provider.generateOutline(project,job.topic); job.outlineProvider = provider.name; await checkpoint(job);}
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
  await checkpoint(job);
  return job;
}
