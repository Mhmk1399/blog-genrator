import { centralDatabase, usesMongo } from "@/lib/mongo";
import type {GenerationJob, ProjectProfile} from "@/lib/types";
import { privateImageUrl, renderArticleHtml } from "@/lib/article-renderer";
import { articleBrief, keywordReport } from "@/lib/editorial";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { readStore, updateStore } from "@/lib/store";
import { sanitizeArticleHtml } from "@/lib/article-html";
import { buildBlogDocument } from "@/lib/blog-document";
import { scoreEditorial, slugify } from "@/lib/engine";
import { previewUrl, validateDate } from "@/lib/decisions";
export async function GET(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  const {id} = await params;
  let job:GenerationJob|undefined,project:ProjectProfile|undefined;
  if(usesMongo()) {
    const db=await centralDatabase();
    job=(await db.collection<GenerationJob & {_id:string}>("jobs").findOne({_id:id},{projection:{_id:0}})) || undefined;
    if(job)project=(await db.collection<ProjectProfile & {_id:string}>("projects").findOne({_id:job.projectId},{projection:{_id:0}})) || undefined;
  } else {
    const data=await readStore();job=data.jobs.find(item=>item.id===id);project=data.projects.find(item=>item.id===job?.projectId);
  }
  if(job)job.images=job.images.map(image=>({...image,data:"",src:privateImageUrl(job!.id,image.id)}));
  if (!job) return NextResponse.json({error: "Not found"}, {status: 404});
  if (project && job.articleHtml) {
    job.blog = buildBlogDocument(project, job);
    job.keywordReport = keywordReport(project,job);
  }
  return NextResponse.json({job, previewUrl: previewUrl(job), renderedHtml: renderArticleHtml(job)}, {headers: {"Cache-Control": "no-store"}});
}
export async function PATCH(req: NextRequest, {params}: {params: Promise<{id: string}>}) {
  if (!isAdmin(req)) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {
    const {id} = await params; const body = await req.json();
    const job = await updateStore(data => {
      const job = data.jobs.find(item => item.id === id); const project = data.projects.find(item => item.id === job?.projectId);
      if (!job || !project) throw new Error("Article or project not found");
      if (job.outcome === "generating") throw new Error("Wait for generation to finish");
      if (["scheduled", "published", "running"].includes(job.publication.runStatus || "") || job.publication.externalId || job.publication.status === "approved") throw new Error("Approved or delivered articles are locked. Create a new draft for changes.");
      if (body.desiredPublicationDate !== undefined) {if (typeof body.desiredPublicationDate !== "string") throw new Error("Choose a valid date"); if (body.desiredPublicationDate) validateDate(body.desiredPublicationDate); job.publication.requestedDate = body.desiredPublicationDate;}
      if (body.publicationTime !== undefined) {if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(body.publicationTime)) throw new Error("Choose a valid publication time"); job.publication.requestedTime = body.publicationTime;}
      if (body.editorial !== undefined) job.editorial = articleBrief(project,job.topic,body.editorial);
      if (body.articleHtml !== undefined) {
        if (typeof body.articleHtml !== "string" || body.articleHtml.length > 100_000 || !body.articleHtml.trim()) throw new Error("Article must contain between 1 and 100000 characters");
        job.articleHtml = sanitizeArticleHtml(body.articleHtml);
      }
      if (body.seo !== undefined) {
        if (!body.seo || typeof body.seo.title !== "string" || typeof body.seo.description !== "string" || typeof body.seo.slug !== "string" || !body.seo.title.trim()) throw new Error("Provide a title, description and slug");
        job.seo = {title: body.seo.title.slice(0,120), description: body.seo.description.slice(0,180), slug: slugify(body.seo.slug)};
      }
      if (body.faqs !== undefined) {
        if (!Array.isArray(body.faqs) || body.faqs.length > 12 || body.faqs.some((faq: {question?: unknown; answer?: unknown}) => !faq || typeof faq.question !== "string" || typeof faq.answer !== "string" || faq.question.length > 1000 || faq.answer.length > 5000)) throw new Error("Provide up to 12 valid questions and answers");
        job.faqs = body.faqs;
      }
      const requestedDate = job.publication.requestedDate, requestedTime = job.publication.requestedTime;
      job.publication = {requestedDate, requestedTime, status: "invalidated", active: false};
      if (job.articleHtml) {job.stages.review.status = "pending"; job.currentStage = "review"; job.outcome = "review_required"; job.score = scoreEditorial(job); job.keywordReport = keywordReport(project,job); job.blog = buildBlogDocument(project, job);}
      job.reviewNonce = randomUUID(); job.telegram = {status: "not-requested"}; job.updatedAt = new Date().toISOString();
      return job;
    });
    return NextResponse.json({job, previewUrl: previewUrl(job)});
  } catch (error) {return NextResponse.json({error: error instanceof Error ? error.message : "Unable to save article"}, {status: 400});}
}
