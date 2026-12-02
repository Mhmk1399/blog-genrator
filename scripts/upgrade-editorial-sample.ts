import {loadEnvConfig} from "@next/env";
import {randomUUID} from "node:crypto";
loadEnvConfig(process.cwd());
async function main(){
 const {readStore,updateStore}=await import("../lib/store");
 const {articleBrief}=await import("../lib/editorial");
 const {completeDraft}=await import("../lib/generation-runner");
 const {generationProvider}=await import("../lib/providers");
 const {sendTelegramReport}=await import("../lib/telegram");
 const {previewUrl}=await import("../lib/decisions");
 const snapshot=await readStore(),project=snapshot.projects.find(project=>project.connection?.uriEnv==="CHEETAH_NOVA_MONGODB_URI");
 if(!project)throw new Error("CheetahNova is not connected");
 const candidate=snapshot.jobs.find(job=>job.projectId===project.id && !job.publication.externalId && job.publication.status!=="approved" && job.outcome!=="generating");
 if(!candidate)throw new Error("No unlocked article is available for this upgrade");
 const job=await updateStore(data=>{
  const current=data.jobs.find(job=>job.id===candidate.id)!;
  if(current.publication.externalId||current.publication.status==="approved"||current.outcome==="generating")throw new Error("The article changed; review its latest status");
  current.editorial=articleBrief(project,current.topic,{primaryKeyword:project.editorial!.keywords[0].primary,secondaryKeywords:project.editorial!.keywords[0].secondary,pillarIds:project.editorial!.keywords[0].pillarIds,imageCount:3});
  const cover=current.images.find(image=>image.role==="cover")||current.images[0];
  current.images=cover?[{...cover,role:"cover"}]:[];
  current.outcome="generating";current.useOpenAI=true;current.reviewNonce=randomUUID();
  current.publication={requestedDate:current.publication.requestedDate,requestedTime:current.publication.requestedTime,status:"unapproved",active:false};
  current.stages.outline.status="pending";current.stages.content.status="invalidated";current.stages.image.status="invalidated";current.stages.review.status="invalidated";
  current.telegram={status:"not-requested"};delete current.error;delete current.keywordReport;delete current.blog;
  return structuredClone(current);
 });
 async function save(){await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===job.id);if(index>=0)data.jobs[index]=structuredClone(job);});}
 try {
  await completeDraft(job,project,generationProvider(project,true),async current=>{Object.assign(job,current);await save();});
  job.telegram=await sendTelegramReport(project,job);await save();
  console.log(JSON.stringify({id:job.id,title:job.seo.title,images:job.images.length,cover:job.images.filter(image=>image.role==="cover").length,inline:job.images.filter(image=>image.role==="inline").length,words:job.keywordReport?.wordCount,primaryKeyword:job.keywordReport?.primary.keyword,internalLinks:job.keywordReport?.internalLinks.length,warnings:job.keywordReport?.warnings,telegram:job.telegram.status,previewUrl:previewUrl(job)}));
 }catch(error){job.outcome="failed";job.error=error instanceof Error?error.message:"Upgrade failed";await save();throw error;}
 process.exit(0);
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Unable to upgrade the sample");process.exit(1);});
