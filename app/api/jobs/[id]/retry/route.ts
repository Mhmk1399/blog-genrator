import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { updateStore } from "@/lib/store";
import { completeDraft } from "@/lib/generation-runner";
import { generationProvider } from "@/lib/providers";
import { sendTelegramReport } from "@/lib/telegram";
import { previewUrl } from "@/lib/decisions";
import type { GenerationJob } from "@/lib/types";
export async function POST(req: NextRequest,{params}:{params:Promise<{id:string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error:"Unauthorized"},{status:401});
  const {id}=await params;
  let working: GenerationJob | undefined;
  const save = async (job:GenerationJob)=>{await updateStore(data=>{const index=data.jobs.findIndex(item=>item.id===id);if(index>=0)data.jobs[index]=structuredClone(job);});};
  try {
    const result=await updateStore(data=>{
      const job=data.jobs.find(item=>item.id===id); const project=data.projects.find(item=>item.id===job?.projectId);
      if(!job || !project)throw new Error("Article or project not found");
      if(job.outcome!=="failed" || job.publication.externalId || job.publication.status==="approved")throw new Error("Only failed, unpublished generation can be retried");
      job.outcome="generating";delete job.error;job.reviewNonce=randomUUID();job.telegram={status:"not-requested"};
      return {job:structuredClone(job),project};
    });
    working=result.job;
    await completeDraft(working,result.project,generationProvider(result.project,working.useOpenAI),save);
    working.telegram=await sendTelegramReport(result.project,working);
    await save(working);
    return NextResponse.json({job:working,previewUrl:previewUrl(working)});
  } catch(error) {
    const message=error instanceof Error?error.message:"Generation could not be completed";
    if(working){working.outcome="failed";working.error=message;working.updatedAt=new Date().toISOString();await save(working);}
    return NextResponse.json({error:message},{status:working?502:409});
  }
}
