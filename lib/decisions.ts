import { randomUUID } from "node:crypto";
import { advanceJob } from "./workflow";
import { approvePublication } from "./publication-approval";
import { publicationFingerprint } from "./publisher";
import { deliverToDestination, destinationFingerprint } from "./destination";
import { sendTelegramReport } from "./telegram";
import { createPreviewToken } from "./preview-token";
import { dueJobIds, updateStore } from "./store";
import type { GenerationJob } from "./types";
export interface DecisionInput {action: "approve" | "reject" | "request-review"; publishNow?: boolean; desiredPublicationDate?: string; publicationTime?: string}
export function previewUrl(job: GenerationJob) {
  return process.env.PREVIEW_SIGNING_SECRET && job.articleHtml ? `/preview/${job.id}?token=${encodeURIComponent(createPreviewToken(job.id))}` : undefined;
}
export function validateDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Choose a valid publication date (YYYY-MM-DD)");
  const value = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(value.getTime()) || value.toISOString().slice(0,10) !== date) throw new Error("Choose a valid calendar date");
}
export async function decideJob(id: string, input: DecisionInput, approvedBy: string, validate?: (job: GenerationJob, project: import("./types").ProjectProfile) => void): Promise<{job: GenerationJob; message: string; error?: string; previewUrl?: string}> {
  if (input.publishNow !== undefined && typeof input.publishNow !== "boolean") throw new Error("publishNow must be a boolean");
  if (!["approve", "reject", "request-review"].includes(input.action)) throw new Error("Unknown decision");
  // Capture and persist review state before sending Telegram; no network request holds the archive lock.
  if (input.action === "request-review") {
    const result = await updateStore(data => {
      const job = data.jobs.find(item => item.id === id); const project = data.projects.find(item => item.id === job?.projectId);
      if (!job || !project) throw new Error("Article or project not found");
      validate?.(job, project);
      if (job.outcome === "generating" || !job.articleHtml) throw new Error("Wait for the article to finish generating");
      if (["scheduled", "published", "running"].includes(job.publication.runStatus || "") || job.publication.status === "approved") throw new Error("This article is already approved for delivery");
      if (!project.telegramEnabled) throw new Error("Enable Telegram reports in this project's settings first");
      if (input.desiredPublicationDate) {validateDate(input.desiredPublicationDate); job.publication.requestedDate = input.desiredPublicationDate;}
      if (input.publicationTime) {if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.publicationTime)) throw new Error("Choose a valid publication time"); job.publication.requestedTime = input.publicationTime;}
      job.reviewNonce = randomUUID();
      job.publication.status = "unapproved";
      job.telegram = {status: "not-requested"};
      return {job: structuredClone(job), project};
    });
    const telegram = await sendTelegramReport(result.project, result.job);
    const job = await updateStore(data => {
      const current = data.jobs.find(item => item.id === id)!;
      if (current.reviewNonce === result.job.reviewNonce) current.telegram = telegram;
      return current;
    });
    return {job, previewUrl: previewUrl(job), message: telegram.status === "sent" ? "Sent to Telegram for your approval." : telegram.detail || "Telegram delivery is unavailable."};
  }
  return updateStore(async data => {
    const job = data.jobs.find(item => item.id === id); const project = data.projects.find(item => item.id === job?.projectId);
    if (!job || !project) throw new Error("Article or project not found");
    validate?.(job, project);
    if (job.outcome === "generating" || !job.articleHtml) throw new Error("Wait for the article to finish generating");
    if (["scheduled", "published"].includes(job.publication.runStatus || "")) {
      if (input.action === "approve") return {job, message: "This article has already been delivered."};
      throw new Error("This article is already delivered. Manage it on the destination site.");
    }
    if (input.action === "reject") {
      if (job.publication.status === "approved") throw new Error("Approved delivery cannot be rejected here. Resolve any failed delivery first.");
      job.publication = {requestedDate: job.publication.requestedDate, requestedTime: job.publication.requestedTime, status: "rejected", rejectedAt: new Date().toISOString(), active: false};
      job.reviewNonce = randomUUID();
      job.updatedAt = new Date().toISOString();
      return {job, message: "Article rejected. It remains in your draft library."};
    }
    if (process.env.ENABLE_PUBLICATION_RUNNER !== "true") throw new Error("Publishing is globally disabled. Enable publication delivery before approving articles.");
    if (!project.publisher.enabled || project.publisher.adapter !== "successvan-mongodb") throw new Error("Configure and enable the project's MongoDB publishing destination first");
    if (job.publication.status !== "approved" || !job.publication.destinationFingerprint) {
      if (input.desiredPublicationDate) {validateDate(input.desiredPublicationDate); job.publication.requestedDate = input.desiredPublicationDate;}
      if (input.publicationTime) {if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.publicationTime)) throw new Error("Choose a valid time"); job.publication.requestedTime = input.publicationTime;}
      if (job.stages.review.status === "pending") await advanceJob(job, project, "review", "approve");
      if (job.outcome !== "draft" || job.stages.review.status !== "approved") throw new Error("Finish all generation and review stages before approval");
      if (input.publishNow) {
        job.publication = {...job.publication, status: "approved", approvedAt: new Date().toISOString(), scheduledFor: new Date().toISOString(), approvalFingerprint: publicationFingerprint(job), active: false};
      } else {
        const result = approvePublication(job, project);
        if (result.error) return {job, error: result.error, message: result.error};
      }
      job.publication.approvedBy = approvedBy;
      job.publication.destinationFingerprint = destinationFingerprint(project);
    }
    try {
      await deliverToDestination(project, job);
      return {job, message: job.publication.runStatus === "published" ? "Article published to the project's database." : "Article approved and scheduled in the project's database."};
    } catch (error) {
      job.publication.runStatus = "failed";
      job.publication.error = error instanceof Error ? error.message : "Delivery failed";
      return {job, error: job.publication.error, message: "Approval saved, but delivery failed. Fix the destination settings and retry."};
    }
  });
}
export async function runDuePublications() {
  if (process.env.ENABLE_PUBLICATION_RUNNER !== "true") return {published: 0, failed: 0};
  const due = await dueJobIds();
  let published = 0, failed = 0;
  for (const candidate of due) {
    await updateStore(async data => {
      const job = data.jobs.find(item => item.id === candidate); const project = data.projects.find(item => item.id === job?.projectId);
      if (!job || !project || job.publication.status !== "approved" || job.publication.runStatus === "published") return;
      try {await deliverToDestination(project, job); published++;}
      catch (error) {job.publication.runStatus = "failed"; job.publication.error = error instanceof Error ? error.message : "Delivery failed"; failed++;}
    });
  }
  return {published, failed};
}
