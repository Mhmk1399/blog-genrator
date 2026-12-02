import { articleBrief } from "@/lib/editorial";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { newJob } from "@/lib/engine";
import { readStore, updateStore } from "@/lib/store";
import { previewUrl, validateDate } from "@/lib/decisions";
import { jobSummary } from "@/lib/dashboard";
export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  return NextResponse.json({jobs: (await readStore()).jobs.map(jobSummary)}, {headers: {"Cache-Control": "no-store"}});
}
export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  let jobId = "";
  try {
    const body = await req.json();
    const {job} = await updateStore(data => {
      const project = data.projects.find(item => item.id === body.projectId);
      if (!project) throw new Error("Project not found");
      if (body.generateDraft === true && data.jobs.some(job => job.projectId === project.id && (job.outcome === "generating" || job.generationQueued || job.telegramQueued))) throw new Error("This project already has a queued or running draft. Wait for it to finish.");
      const automaticTopic=body.automaticTopic===true;
      if(automaticTopic&&(!project.siteIntelligence?.enabled||body.useOpenAI===false))throw new Error("Enable site intelligence and OpenAI to select a topic automatically");
      const topic = automaticTopic?"AI-selected article for "+project.brand:String(body.topic || "").trim();
      if (!topic || topic.length > 500) throw new Error("Topic must contain between 1 and 500 characters");
      const requestedDate = String(body.desiredPublicationDate || "");
      if (requestedDate) validateDate(requestedDate);
      if (body.publicationTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(body.publicationTime)) throw new Error("Choose a valid publication time");
      const created = newJob(project, topic, requestedDate);
      created.automaticTopic=automaticTopic;
      if(automaticTopic)created.useOpenAI=true;
      created.editorial = articleBrief(project,topic,{primaryKeyword:body.primaryKeyword,secondaryKeywords:body.secondaryKeywords,pillarIds:body.pillarIds,imageCount:body.imageCount});
      created.publication.requestedTime = body.publicationTime || project.publicationTime;
      if (typeof body.useOpenAI === "boolean") created.useOpenAI = body.useOpenAI;
      if (body.imagePrompt !== undefined && (typeof body.imagePrompt !== "string" || body.imagePrompt.length > 1500)) throw new Error("Image prompt must be at most 1500 characters");
      if (body.imagePrompt?.trim()) created.imagePrompt = body.imagePrompt.trim();
      if (body.generateDraft === true) {created.outcome = "generating"; created.generationQueued = true;}
      data.jobs.push(created);
      return {job: structuredClone(created)};
    }, {hydrateImages:false});
    jobId = job.id;
    return NextResponse.json({job, previewUrl: previewUrl(job)}, {status: 201, headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to generate article";
    if (jobId) await updateStore(data => {const job = data.jobs.find(item => item.id === jobId); if (job && job.outcome === "generating") {job.outcome = "failed"; job.error = message; job.updatedAt = new Date().toISOString();}});
    return NextResponse.json({error: message, jobId: jobId || undefined}, {status: 400});
  }
}
