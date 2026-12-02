import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { updateStore } from "@/lib/store";
import { previewUrl } from "@/lib/decisions";
import type { GenerationJob } from "@/lib/types";
export async function POST(req: NextRequest,{params}:{params:Promise<{id:string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error:"Unauthorized"},{status:401});
  const {id}=await params;
  let working: GenerationJob | undefined;
  try {
    const result=await updateStore(data=>{
      const job=data.jobs.find(item=>item.id===id); const project=data.projects.find(item=>item.id===job?.projectId);
      if(!job || !project)throw new Error("Article or project not found");
      if(job.outcome!=="failed" || job.publication.externalId || job.publication.status==="approved")throw new Error("Only failed, unpublished generation can be retried");
      if(data.jobs.some(other=>other.id!==job.id && other.projectId===project.id && (other.outcome==="generating"||other.generationQueued||other.telegramQueued)))throw new Error("This project already has a queued or running draft");
      job.generationQueued=true;job.telegramQueued=false;job.updatedAt=new Date().toISOString();
      job.outcome="generating";delete job.error;job.reviewNonce=randomUUID();job.telegram={status:"not-requested"};
      return {job:structuredClone(job)};
    },{hydrateImages:false});
    working=result.job;
    return NextResponse.json({job:working,previewUrl:previewUrl(working)});
  } catch(error) {
    const message=error instanceof Error?error.message:"Generation could not be completed";
    if(working){working.outcome="failed";working.error=message;working.updatedAt=new Date().toISOString();await updateStore(data=>{const job=data.jobs.find(item=>item.id===id);if(job)Object.assign(job,working);},{hydrateImages:false});}
    return NextResponse.json({error:message},{status:working?502:409});
  }
}
