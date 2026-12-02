import {buildBlogDocument} from "@/lib/blog-document";
import {NextRequest,NextResponse} from "next/server";
import {isAdmin} from "@/lib/auth";
import {updateStore} from "@/lib/store";
import {sendTelegramReport} from "@/lib/telegram";
import type {GenerationJob,StageName} from "@/lib/types";
import {advanceJob} from "@/lib/workflow";
import {generationProvider} from "@/lib/providers";
import {prepareSiteArticle} from "@/lib/site-intelligence";
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
  if(!isAdmin(req))return NextResponse.json({error:"Unauthorized"},{status:401});
  let working:GenerationJob|undefined;
  const save=async(job:GenerationJob)=>{await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===job.id);if(index>=0)data.jobs[index]=structuredClone(job);});};
  try{
    const {id}=await params,body=await req.json(),stage=body.stage as StageName,action=body.action as "approve"|"regenerate";
    if(!["approve","regenerate"].includes(action)||!["outline","content","image","review"].includes(stage))throw new Error("Invalid stage action");
    const reserved=await updateStore(data=>{
      const job=data.jobs.find(item=>item.id===id),project=data.projects.find(item=>item.id===job?.projectId);
      if(!job||!project)throw new Error("Article or project not found");
      if(job.outcome==="generating")throw new Error("Wait for the current generation to finish");
      if(job.publication.externalId||job.publication.status==="approved")throw new Error("Approved transfers are locked. Create a new draft for revisions.");
      job.outcome="generating";job.updatedAt=new Date().toISOString();
      return {job:structuredClone(job),project:structuredClone(project)};
    });
    working=reserved.job;let project=reserved.project;
    const provider=generationProvider(project,working.useOpenAI);
    if(stage==="outline"||(stage==="content"&&action==="regenerate"&&!working.sitePlan))project=await prepareSiteArticle(working,project,provider,save);
    const next=structuredClone(working);
    await advanceJob(next,project,stage,action,provider,async partial=>{working!.images=structuredClone(partial.images);await save(working!);});
    working=next;if(working.outcome==="generating")working.outcome="review_required";
    working.blog=working.articleHtml?buildBlogDocument(project,working):undefined;
    if(stage==="review"&&action==="approve"&&working.telegram.status==="not-requested")working.telegram=await sendTelegramReport(project,working);
    await save(working);
    return NextResponse.json({job:working},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    const message=error instanceof Error?error.message:"Invalid request";
    if(working){working.outcome="failed";working.error=message;working.updatedAt=new Date().toISOString();await save(working);}
    return NextResponse.json({error:message},{status:400});
  }
}
