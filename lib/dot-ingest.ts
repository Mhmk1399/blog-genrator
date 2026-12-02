import { newJob } from "./engine";
import type { StoreData } from "./types";

export interface DotArticleRequest {
  projectId?: unknown;
  deliveryId?: unknown;
  prompt?: unknown;
  desiredPublicationDate?: unknown;
}

export function ingestDotRequests(data: StoreData, requests: DotArticleRequest[], fallbackDeliveryId = "") {
  return requests.map((item, index) => {
    try {
      const projectId = String(item.projectId || "");
      const deliveryId = String(item.deliveryId || fallbackDeliveryId || "");
      if (!deliveryId) throw new Error("Each article requires a deliveryId");
      const idempotencyKey = `${projectId}:${deliveryId}`;
      const existing = data.jobs.find((job) => job.deliveryId === idempotencyKey);
      if (existing) return { index, deliveryId, idempotent: true, jobId: existing.id, outcome: existing.outcome, currentStage: existing.currentStage };
      const project = data.projects.find((candidate) => candidate.id === projectId);
      if (!project) throw new Error("Registered project not found");
      const prompt = String(item.prompt || "").trim();
      const desiredDate = String(item.desiredPublicationDate || "");
      if (!prompt) throw new Error("Prompt is required");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(desiredDate)) throw new Error("desiredPublicationDate must be YYYY-MM-DD");
      const job = newJob(project, prompt, desiredDate, idempotencyKey);
      data.jobs.push(job);
      return { index, deliveryId, idempotent: false, jobId: job.id, outcome: job.outcome, currentStage: job.currentStage };
    } catch (error) {
      return { index, deliveryId: item.deliveryId, error: error instanceof Error ? error.message : "Invalid article request" };
    }
  });
}
