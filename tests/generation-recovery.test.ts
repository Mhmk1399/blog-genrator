import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";

test("recovery finishes saved text and images without generation, preserves approval and skips queued and active work", async () => {
  const directory=await mkdtemp(path.join(tmpdir(),"draft-recovery-"));
  process.env.BLOG_DATA_DIR=directory; process.env.BLOG_STORAGE="file";
  const {configureProject}=await import("../lib/projects");
  const {newJob}=await import("../lib/engine");
  const {LocalGenerationProvider}=await import("../lib/providers");
  const {completeDraft,finalizeSavedDraft,hasCompleteSavedDraft}=await import("../lib/generation-runner");
  const {recoverStaleGenerations}=await import("../lib/generation-cycles");
  const {readStore,updateStore}=await import("../lib/store");
  try {
    const project=configureProject({name:"Test",brand:"Test",siteUrl:"https://example.com",telegramEnabled:true});
    const job=newJob(project,"A saved article","");job.outcome="generating";
    await completeDraft(job,project,new LocalGenerationProvider(),async()=>undefined);
    const original={html:job.articleHtml,images:structuredClone(job.images),nonce:job.reviewNonce};
    job.outcome="generating";job.currentStage="image";job.stages.image.status="pending";job.stages.review.status="invalidated";
    job.updatedAt="2026-12-01T10:00:00Z";
    const incomplete=structuredClone(job);incomplete.id="incomplete";incomplete.images=[];
    assert.equal(hasCompleteSavedDraft(incomplete),false);
    await assert.rejects(()=>finalizeSavedDraft(incomplete,project),/unfinished/);
    const queued=structuredClone(incomplete);queued.id="queued";queued.generationQueued=true;
    const active=structuredClone(incomplete);active.id="active";active.updatedAt="2026-12-01T10:59:00Z";
    await updateStore(data=>{data.projects.push(project);data.jobs.push(job,incomplete,queued,active);});
    let reports=0;
    const report=async()=>{reports++;return {status:"sent" as const};};
    assert.equal(await recoverStaleGenerations(new Date("2026-12-01T11:00:00Z"),report),2);
    const saved=(await readStore()).jobs;
    assert.equal(saved[0].outcome,"review_required");assert.equal(saved[0].stages.review.status,"pending");
    assert.equal(saved[0].articleHtml,original.html);assert.equal(JSON.stringify(saved[0].images),JSON.stringify(original.images));
    assert.equal(saved[0].reviewNonce,original.nonce);assert.equal(saved[0].publication.status,"unapproved");
    assert.ok(saved[0].score);assert.ok(saved[0].blog);assert.equal(reports,1);
    assert.equal(saved[1].outcome,"failed");assert.equal(saved[2].outcome,"generating");assert.equal(saved[3].outcome,"generating");
    await recoverStaleGenerations(new Date("2026-12-01T11:00:00Z"),report);assert.equal(reports,1);
  }finally{await rm(directory,{recursive:true,force:true});}
});
