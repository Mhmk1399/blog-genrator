import { createHash } from "node:crypto";
import type { GenerationJob, ProjectProfile, StoreData } from "./types";

export interface PublicationAdapter {
  readonly name: string;
  schedule(input: { project: ProjectProfile; job: GenerationJob; publishAt: Date }): Promise<{ externalId: string }>;
}

export class DisabledPublicationAdapter implements PublicationAdapter {
  readonly name = "disabled";
  async schedule(): Promise<never> {
    throw new Error("No live CMS publication adapter is configured");
  }
}

export class MockPublicationAdapter implements PublicationAdapter {
  readonly name = "mock";
  async schedule(input: { project: ProjectProfile; job: GenerationJob; publishAt: Date }) {
    const seed = `${input.project.publisher.destination}:${input.job.id}:${input.publishAt.toISOString()}`;
    return { externalId: `mock-${createHash("sha256").update(seed).digest("hex").slice(0, 16)}` };
  }
}

export function publicationFingerprint(job: GenerationJob) {
  return createHash("sha256").update(JSON.stringify({
    articleHtml: job.articleHtml, faqs: job.faqs, seo: job.seo,
    editorial: job.editorial, sitePlan:job.sitePlan,
    images: job.images.map(({ id, prompt, data, role, sectionId, caption, alt, mimeType, encoding }) => ({ id, prompt, role, sectionId, caption, alt, mimeType, encoding, dataHash: createHash("sha256").update(data).digest("hex") })),
  })).digest("hex");
}

export async function runApprovedPublication(
  data: StoreData,
  jobId: string,
  adapter: PublicationAdapter,
  now = new Date(),
  windowMinutes = 60,
) {
  const job = data.jobs.find((item) => item.id === jobId);
  if (!job) throw new Error("Job not found");
  const project = data.projects.find((item) => item.id === job.projectId);
  if (!project) throw new Error("Project not found");
  if (!project.publisher.enabled || !project.publisher.destination) throw new Error("Publishing destination is not explicitly configured");
  if (project.publisher.adapter !== "mock" || adapter.name !== "mock") throw new Error("Configured publishing adapter is unavailable");
  if (job.publication.status !== "approved" || !job.publication.approvalFingerprint) throw new Error("Article does not have a valid publication approval");
  if (job.publication.approvalFingerprint !== publicationFingerprint(job)) throw new Error("Article changed after approval; reapproval is required");
  if (!job.publication.scheduledFor) throw new Error("Approved article has no publication instant");
  if (job.publication.runStatus === "mock-published" && job.publication.externalId) {
    return { job, idempotent: true, simulation: true };
  }
  const scheduled = new Date(job.publication.scheduledFor);
  if (Number.isNaN(scheduled.getTime())) throw new Error("Approved publication instant is invalid");
  const safeWindowMinutes = Number.isFinite(windowMinutes) ? Math.max(5, Math.min(180, windowMinutes)) : 60;
  const windowMs = safeWindowMinutes * 60_000;
  if (now < scheduled) throw new Error("Article is approved but not due");
  if (now.getTime() - scheduled.getTime() > windowMs) throw new Error("Publication window expired; a fresh date and approval are required");
  job.publication.runStatus = "running";
  job.publication.active = true;
  job.publication.attemptedAt = now.toISOString();
  try {
    const result = await adapter.schedule({ project, job, publishAt: scheduled });
    job.publication.runStatus = "mock-published";
    job.publication.externalId = result.externalId;
    job.publication.active = false;
    job.updatedAt = now.toISOString();
    return { job, idempotent: false, simulation: true };
  } catch (error) {
    job.publication.runStatus = "failed";
    job.publication.active = false;
    throw error;
  }
}
