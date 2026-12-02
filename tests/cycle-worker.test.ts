import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
test("concurrent cycle workers reserve one draft, checkpoint images and send one approval report",async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),"draft-cycle-"));
 process.env.BLOG_DATA_DIR=directory;process.env.BLOG_STORAGE="file";
 const {configureProject}=await import("../lib/projects");
 const {configureEditorial}=await import("../lib/editorial");
 const {configureCycle}=await import("../lib/cycle-time");
 const {runGenerationCycles}=await import("../lib/generation-cycles");
 const {LocalGenerationProvider}=await import("../lib/providers");
 const {readStore,updateStore}=await import("../lib/store");
 try{
  const owner=configureProject({name:"Test",brand:"Test",siteUrl:"https://example.com",publicationTimezone:"UTC",telegramEnabled:true});
  owner.editorial=configureEditorial({wordCountMin:400,wordCountMax:1000,imageCount:3,pillars:[],keywords:[{id:"one",primary:"booking system",secondary:[],intent:"informational",pillarIds:[],topics:["How to choose a booking system","How to test booking rules"]}]},owner);
  owner.generationCycle=configureCycle({enabled:true,weekdays:[1],generationTime:"09:00"},owner,new Date("2026-12-01T10:00:00Z"));
  await updateStore(data=>{data.projects.push(owner);});
  let reports=0;
  const dependencies={now:new Date("2026-12-07T09:00:01Z"),providerFor:()=>new LocalGenerationProvider(),report:async()=>{reports++;return {status:"sent" as const};}};
  const outcomes=await Promise.all([runGenerationCycles(dependencies),runGenerationCycles(dependencies)]);
  const data=await readStore();
  assert.equal(outcomes.reduce((sum,result)=>sum+result.generated,0),1);assert.equal(data.jobs.length,1);assert.equal(reports,1);
  assert.equal(data.jobs[0].images.length,3);assert.equal(data.jobs[0].stages.review.status,"pending");assert.equal(data.jobs[0].publication.status,"unapproved");
  assert.equal(data.jobs[0].outcome,"review_required");assert.equal(data.projects[0].generationCycle?.nextRunAt,"2026-12-14T09:00:00.000Z");
  const broken={...dependencies,now:new Date("2026-12-14T09:00:01Z"),providerFor:()=>({name:"broken",generateContent:async()=>{throw new Error("Temporary provider failure");},generateImage:new LocalGenerationProvider().generateImage})};
  await runGenerationCycles(broken);
  await runGenerationCycles(broken);
  const failed=await readStore();assert.equal(failed.jobs.length,2);assert.equal(failed.jobs[1].outcome,"failed");assert.equal(reports,1);
  assert.match(failed.projects[0].generationCycle!.lastError!,/Temporary provider failure/);
 }finally{await rm(directory,{recursive:true,force:true});}
});
