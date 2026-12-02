import {validateDate} from "./decisions";
import { articleBrief } from "./editorial";
import { newJob } from "./engine";
import { generationProvider, type GenerationProvider } from "./providers";
import { sendTelegramReport } from "./telegram";
import type { DirectCaller } from "./caller-auth";
import type { GenerationJob, ProjectProfile, StoreData } from "./types";
import { advanceJob } from "./workflow";

export interface DirectDraftRequest {
  deliveryId?: unknown;
  projectId?: unknown;
  prompt?: unknown;
  desiredPublicationDate?: unknown;
}

interface Dependencies {
  providerFor?: (project: ProjectProfile) => GenerationProvider;
  report?: (project: ProjectProfile, job: GenerationJob) => Promise<GenerationJob["telegram"]>;
}

function outcome(job: GenerationJob, deliveryId: string, idempotent: boolean) {
  return {
    deliveryId, idempotent, jobId: job.id, projectId: job.projectId,
    outcome: job.outcome, currentStage: job.currentStage, score: job.score,
    seo: job.seo, telegram: job.telegram,
  };
}

export async function createDirectDrafts(
  data: StoreData,
  caller: DirectCaller,
  requests: DirectDraftRequest[],
  dependencies: Dependencies = {},
) {
  if (!requests.length || requests.length > 5) throw new Error("Provide between one and five article requests");
  const providerFor = dependencies.providerFor || generationProvider;
  const report = dependencies.report || sendTelegramReport;
  const results: Array<Record<string, unknown>> = [];

  for (const item of requests) {
    const projectId = String(item.projectId || "");
    const deliveryId = String(item.deliveryId || "");
    if (!caller.projectIds.includes(projectId)) {
      results.push({ deliveryId, projectId, error: "Caller is not authorized for this project" });
      continue;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(deliveryId)) {
      results.push({ deliveryId, projectId, error: "A valid deliveryId is required" });
      continue;
    }
    const idempotencyKey = `direct:${caller.id}:${projectId}:${deliveryId}`;
    const existing = data.jobs.find((job) => job.deliveryId === idempotencyKey);
    if (existing) {
      results.push(outcome(existing, deliveryId, true));
      continue;
    }
    const project = data.projects.find((candidate) => candidate.id === projectId);
    if (!project) {
      results.push({ deliveryId, projectId, error: "Registered project not found" });
      continue;
    }
    const prompt = String(item.prompt || "").trim();
    const desiredDate = String(item.desiredPublicationDate || "");
    if (!prompt || prompt.length > 500) {
      results.push({ deliveryId, projectId, error: "Prompt must be between 1 and 500 characters" });
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desiredDate)) {
      results.push({ deliveryId, projectId, error: "desiredPublicationDate must be YYYY-MM-DD" });
      continue;
    }

    const job = newJob(project, prompt, desiredDate, idempotencyKey);
    job.editorial = articleBrief(project,prompt);
    data.jobs.push(job);
    try {
      const provider = providerFor(project);
      if (provider.generateOutline) job.outline = await provider.generateOutline(project, job.topic);
      await advanceJob(job, project, "outline", "approve", provider);
      await advanceJob(job, project, "content", "approve", provider);
      await advanceJob(job, project, "image", "approve", provider);
      await advanceJob(job, project, "review", "approve", provider);
      job.telegram = await report(project, job);
      results.push(outcome(job, deliveryId, false));
    } catch (error) {
      job.outcome = "failed";
      job.error = error instanceof Error ? error.message : "Draft generation failed";
      job.updatedAt = new Date().toISOString();
      results.push({ ...outcome(job, deliveryId, false), error: job.error });
    }
  }
  return results;
}

// HTTP direct callers reserve under the archive lease, then perform paid work
// outside it so research/checkpoints cannot deadlock the central archive.
export async function createPersistentDirectDrafts(caller:DirectCaller,requests:DirectDraftRequest[],dependencies:Dependencies={}){
  if(!requests.length||requests.length>5)throw new Error("Provide between one and five article requests");
  const {updateStore}=await import("./store"),{completeDraft}=await import("./generation-runner");
  const results:Array<Record<string,unknown>>=[];
  for(const item of requests){
    const projectId=String(item.projectId||""),deliveryId=String(item.deliveryId||"");
    let working:GenerationJob|undefined;
    try{
      const reserved=await updateStore(data=>{
        if(!caller.projectIds.includes(projectId))throw new Error("Caller is not authorized for this project");
        if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(deliveryId))throw new Error("A valid deliveryId is required");
        const key="direct:"+caller.id+":"+projectId+":"+deliveryId,existing=data.jobs.find(job=>job.deliveryId===key);
        if(existing)return {existing:structuredClone(existing)};
        const project=data.projects.find(project=>project.id===projectId);if(!project)throw new Error("Registered project not found");
        const prompt=String(item.prompt||"").trim(),date=String(item.desiredPublicationDate||"");
        if(!prompt||prompt.length>500)throw new Error("Prompt must be between 1 and 500 characters");
        validateDate(date);
        const job=newJob(project,prompt,date,key);job.editorial=articleBrief(project,prompt);job.outcome="generating";
        data.jobs.push(job);return {job:structuredClone(job),project:structuredClone(project)};
      });
      if(reserved.existing){results.push(outcome(reserved.existing,deliveryId,true));continue;}
      working=reserved.job!;
      const save=async(job:GenerationJob)=>{await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===job.id);if(index>=0)data.jobs[index]=structuredClone(job);});};
      const project=reserved.project!,provider=(dependencies.providerFor||generationProvider)(project);
      await completeDraft(working,project,provider,save);
      working.telegram=await (dependencies.report||sendTelegramReport)(project,working);await save(working);
      results.push(outcome(working,deliveryId,false));
    }catch(error){
      const message=error instanceof Error?error.message:"Draft generation failed";
      if(working){working.outcome="failed";working.error=message;working.updatedAt=new Date().toISOString();await updateStore(data=>{const index=data.jobs.findIndex(job=>job.id===working!.id);if(index>=0)data.jobs[index]=structuredClone(working!);});}
      results.push({deliveryId,projectId,...(working?outcome(working,deliveryId,false):{}),error:message});
    }
  }
  return results;
}
