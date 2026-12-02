import {loadEnvConfig} from "@next/env";
loadEnvConfig(process.cwd());
async function main(){
  const {readStore,updateStore}=await import("../lib/store"),{newJob}=await import("../lib/engine");
  const {articleBrief}=await import("../lib/editorial"),{generationProvider}=await import("../lib/providers");
  const {completeDraft}=await import("../lib/generation-runner"),{sendTelegramReport}=await import("../lib/telegram");
  const {localDate,addDays}=await import("../lib/cycle-time");
  const snapshot=await readStore(),project=snapshot.projects.find(item=>item.name==="CheetahNova");
  if(!project?.siteKnowledge)throw new Error("Complete the site's AI analysis first");
  const existingId=process.argv[2];
  const job=existingId?snapshot.jobs.find(job=>job.id===existingId):newJob(project,"AI-selected service article",addDays(localDate(new Date(),project.publicationTimezone),2),"site-validation:"+Date.now());
  if(!job||job.projectId!==project.id||job.publication.status==="approved"||job.publication.externalId)throw new Error("Choose an unapproved draft from this project");
  job.automaticTopic=true;job.useOpenAI=true;job.outcome="generating";job.editorial=job.editorial||articleBrief(project,job.topic);delete job.error;
  await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===job.id);if(index>=0)data.jobs[index]=structuredClone(job);else data.jobs.push(structuredClone(job));});
  console.log("Site-based draft reserved: "+job.id);
  const save=async(current:typeof job)=>{await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===current.id);if(index>=0)data.jobs[index]=structuredClone(current);});};
  try{
    await completeDraft(job,project,generationProvider(project,true),save);
    job.telegram=await sendTelegramReport(project,job);await save(job);
    console.log(JSON.stringify({id:job.id,title:job.seo.title,topic:job.topic,format:job.sitePlan?.format,angle:job.sitePlan?.angle,service:job.sitePlan?.serviceUrl,sources:job.sitePlan?.sourceUrls,distinctReason:job.sitePlan?.distinctReason,words:job.keywordReport?.wordCount,images:job.images.length,links:job.keywordReport?.internalLinks,telegram:job.telegram.status,publication:job.publication.status},null,2));
    process.exit(0);
  }catch(error){job.outcome="failed";job.error=error instanceof Error?error.message:"Site draft failed";job.updatedAt=new Date().toISOString();await save(job);throw error;}
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Verification failed");process.exit(1);});
