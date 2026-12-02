import { createHmac, timingSafeEqual } from "node:crypto";
import { publicationFingerprint } from "./publisher";
import type { GenerationJob, ProjectProfile } from "./types";
export function reviewCallback(job: GenerationJob, project: ProjectProfile, action: "a" | "r") {
  const secret = process.env.PREVIEW_SIGNING_SECRET;
  if (!secret) throw new Error("Review signing is not configured");
  const payload = JSON.stringify([action, job.id, job.reviewNonce, publicationFingerprint(job), job.publication.requestedDate, job.publication.requestedTime, project.publisher, project.connection]);
  const signature = createHmac("sha256", secret).update(payload).digest("base64url").slice(0,16);
  return `${action}:${job.id}:${signature}`;
}
export function verifyReviewCallback(value: string, job: GenerationJob, project: ProjectProfile) {
  if (!/^[ar]:[a-f0-9-]{36}:[A-Za-z0-9_-]{16}$/.test(value)) return false;
  const expected = reviewCallback(job, project, value[0] as "a" | "r");
  return value.length === expected.length && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}
