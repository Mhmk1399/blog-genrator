import { resolvePublicationInstant } from "./publication-date";
import type { GenerationJob, ProjectProfile } from "./types";
import { publicationFingerprint } from "./publisher";

export function approvePublication(job: GenerationJob, project: ProjectProfile, now = new Date()) {
  if (job.outcome !== "draft" || job.stages.review.status !== "approved") throw new Error("Final editorial review must be approved first");
  const scheduled = resolvePublicationInstant(job.publication.requestedDate, job.publication.requestedTime || project.publicationTime, project.publicationTimezone);
  if (scheduled <= now) {
    job.publication = { requestedDate: job.publication.requestedDate, requestedTime: job.publication.requestedTime, status: "date-required", active: false };
    return { job, error: "Requested date has elapsed; submit a fresh desiredPublicationDate before approval" };
  }
  job.publication = {
    requestedDate: job.publication.requestedDate, requestedTime: job.publication.requestedTime, status: "approved", approvedAt: now.toISOString(),
    scheduledFor: scheduled.toISOString(), approvalFingerprint: publicationFingerprint(job), runStatus: "idle", active: false,
  };
  job.updatedAt = now.toISOString();
  return { job };
}
