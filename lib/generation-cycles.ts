import { randomUUID } from "node:crypto";
import { usesMongo, centralDatabase } from "./mongo";
import { readStore, updateStore, hydrateJobImages } from "./store";
import { newJob } from "./engine";
import { articleBrief } from "./editorial";
import { addDays, localDate, nextCycleInstant } from "./cycle-time";
import { completeDraft, finalizeSavedDraft, hasCompleteSavedDraft } from "./generation-runner";
import { generationProvider, type GenerationProvider } from "./providers";
import { sendTelegramReport } from "./telegram";
import type {GenerationJob, KeywordCluster, ProjectProfile, StoreData} from "./types";
const normalized=(value:string)=>value.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function nextTopic(project:ProjectProfile,jobs:GenerationJob[]):{topic:string;cluster:KeywordCluster}|undefined {
  const relevant=jobs.filter(job=>job.projectId===project.id),used=new Set(relevant.map(job=>normalized(job.topic)));
  const clusters=[...(project.editorial?.keywords||[])].sort((a,b)=>relevant.filter(job=>job.editorial?.primaryKeyword===a.primary).length-relevant.filter(job=>job.editorial?.primaryKeyword===b.primary).length);
  for(const cluster of clusters){const topic=cluster.topics.find(topic=>!used.has(normalized(topic)));if(topic)return {topic,cluster};}
}
export function reserveCycleDraft(data:StoreData,projectId:string,now=new Date()) {
  const project=data.projects.find(project=>project.id===projectId),cycle=project?.generationCycle;
  if(!project || !cycle?.enabled || !cycle.nextRunAt || new Date(cycle.nextRunAt)>now)return null;
  const slot=cycle.nextRunAt;
  // Skip old missed slots instead of creating a paid backfill burst after downtime.
  if(now.getTime()-new Date(slot).getTime()>72*3600_000){cycle.nextRunAt=nextCycleInstant(cycle,project.publicationTimezone,now);cycle.lastError="Old missed generation slots were skipped after downtime.";return null;}
  const deliveryId="cycle:"+project.id+":"+slot;
  const existing=data.jobs.find(job=>job.deliveryId===deliveryId);
  cycle.nextRunAt=nextCycleInstant(cycle,project.publicationTimezone,now);
  if(existing){cycle.lastJobId=existing.id;return null;}
  const selected=nextTopic(project,data.jobs)|| (project.siteIntelligence?.enabled?{topic:"Fresh service-led article for "+project.brand,cluster:project.editorial?.keywords[0]}:undefined);
  if(!selected){cycle.enabled=false;delete cycle.nextRunAt;cycle.lastError="Topic queue exhausted. Add new, distinct topics before resuming the weekly plan.";return null;}
  if(data.jobs.some(job=>job.projectId===project.id && job.outcome==="generating")){cycle.lastError="A draft is already generating. This slot was skipped to avoid overlapping paid requests.";return null;}
  const date=addDays(localDate(now,project.publicationTimezone),cycle.leadDays);
  const job=newJob(project,selected.topic,date,deliveryId);
  job.useOpenAI=true;job.cycleSlot=slot;job.outcome="generating";job.reviewNonce=randomUUID();
  job.editorial=articleBrief(project,selected.topic,selected.cluster?{primaryKeyword:selected.cluster.primary,secondaryKeywords:selected.cluster.secondary,pillarIds:selected.cluster.pillarIds}:{});
  job.publication.requestedTime=project.publicationTime;
  data.jobs.push(job);cycle.lastRunAt=now.toISOString();cycle.lastJobId=job.id;delete cycle.lastError;
  return {job:structuredClone(job),project:structuredClone(project)};
}
async function dueCycleProjectIds(now:Date) {
  if(!usesMongo())return (await readStore()).projects.filter(project=>project.generationCycle?.enabled && project.generationCycle.nextRunAt && project.generationCycle.nextRunAt<=now.toISOString()).map(project=>project.id);
  const db=await centralDatabase();
  return (await db.collection("projects").find({"generationCycle.enabled":true,"generationCycle.nextRunAt":{$type:"string",$lte:now.toISOString()}},{projection:{id:1}}).toArray()).map(project=>String(project.id));
}
export async function runGenerationCycles(dependencies:{now?:Date;providerFor?:(project:ProjectProfile)=>GenerationProvider;report?:typeof sendTelegramReport}={}) {
  const now=dependencies.now||new Date();
  const ids=await dueCycleProjectIds(now);
  let generated=0,failed=0;
  for(const id of ids){
    if(!dependencies.providerFor && (!process.env.OPENAI_API_KEY || process.env.ENABLE_TELEGRAM_DELIVERY!=="true" || !process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID))continue;
    const reserved=await updateStore(data=>reserveCycleDraft(data,id,now));
    if(!reserved)continue;
    const {job,project}=reserved;
    async function checkpoint(current:GenerationJob) {
      await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===current.id);if(index>=0)data.jobs[index]=structuredClone(current);});
    }
    try {
      await completeDraft(job,project,dependencies.providerFor?dependencies.providerFor(project):generationProvider(project,true),checkpoint);
      job.telegram=await (dependencies.report||sendTelegramReport)(project,job);
      await checkpoint(job);
      await updateStore(data=>{const cycle=data.projects.find(project=>project.id===id)?.generationCycle;if(cycle && cycle.lastJobId===job.id)cycle.lastError=job.telegram.status==="sent"?undefined:job.telegram.detail||"The draft was generated but Telegram delivery needs attention.";});
      generated++;
    }catch(error){
      job.outcome="failed";job.error=error instanceof Error?error.message:"Automatic draft generation failed";job.updatedAt=new Date().toISOString();
      await checkpoint(job);
      await updateStore(data=>{const cycle=data.projects.find(project=>project.id===id)?.generationCycle;if(cycle && cycle.lastJobId===job.id)cycle.lastError=job.error;});
      failed++;
    }
  }
  return {generated,failed};
}

export async function recoverStaleGenerations(now=new Date(), report: typeof sendTelegramReport = sendTelegramReport){
  // Each image checkpoint refreshes updatedAt. Individual provider calls are capped at two minutes.
  const cutoff=new Date(now.getTime()-10*60_000).toISOString();
  const filter = (job: GenerationJob) => job.outcome === "generating" && !job.generationQueued && !job.telegramQueued && job.updatedAt < cutoff;
  let ids:string[];
  if(usesMongo()) {
    const db=await centralDatabase();
    ids=(await db.collection("jobs").find({outcome:"generating",generationQueued:{$ne:true},telegramQueued:{$ne:true},updatedAt:{$lt:cutoff}},{projection:{id:1}}).toArray()).map(job=>String(job.id));
  } else ids=(await readStore({hydrateImages:false})).jobs.filter(filter).map(job=>job.id);
  if(!ids.length)return 0;
  const recovered = await updateStore(async data=>{
    const ready: Array<{job: GenerationJob; project: ProjectProfile}> = [];
    let count=0;
    for(const job of data.jobs){
      if(!ids.includes(job.id)||!filter(job))continue;
      const project=data.projects.find(project=>project.id===job.projectId);
      if(project && hasCompleteSavedDraft(job)) {
        await finalizeSavedDraft(job,project);
        ready.push({job:structuredClone(job),project:structuredClone(project)});
      } else {
        job.outcome="failed";job.error="Generation stopped before completion. Retry to resume the saved stages.";job.updatedAt=now.toISOString();
      }
      const cycle=project?.generationCycle;
      if(cycle?.lastJobId===job.id)cycle.lastError=job.outcome==="failed"?job.error:undefined;
      count++;
    }
    return {count,ready};
  },{hydrateImages:false});
  for(const {job,project} of recovered.ready) {
    try {await hydrateJobImages(job);job.telegram=await report(project,job);}
    catch {job.telegram={status:"failed",detail:"The recovered draft is ready. Request a fresh review from the dashboard."};}
    await updateStore(data=>{const saved=data.jobs.find(item=>item.id===job.id);if(saved && saved.reviewNonce===job.reviewNonce)saved.telegram=job.telegram;},{hydrateImages:false});
  }
  return recovered.count;
}
