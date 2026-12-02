import assert from "node:assert/strict";
import test from "node:test";
import {configureProject} from "../lib/projects";
import {articleBrief,configureEditorial,keywordReport} from "../lib/editorial";
import {configureCycle,nextCycleInstant} from "../lib/cycle-time";
import {reserveCycleDraft} from "../lib/generation-cycles";
import {newJob} from "../lib/engine";
import {imagePlan} from "../lib/image-plan";
import {renderArticleHtml} from "../lib/article-renderer";
import type {ProjectProfile,StoreData} from "../lib/types";
function project():ProjectProfile {
 const owner=configureProject({name:"Test",brand:"Test",siteUrl:"https://example.com",publicationTimezone:"Europe/London",telegramEnabled:true});
 owner.editorial=configureEditorial({wordCountMin:400,wordCountMax:1200,imageCount:3,pillars:[{id:"booking",title:"Booking",url:"https://example.com/booking",anchorText:"booking systems",keywords:["booking system"]}],keywords:[{id:"cluster",primary:"booking system",secondary:["appointments"],intent:"commercial",pillarIds:["booking"],topics:["Choosing a booking system","Testing booking rules"]}]},owner);
 return owner;
}
test("weekly plan resolves project-local slots across DST and rejects duplicate weekday selections",()=>{
 const now=new Date("2026-03-27T12:00:00Z");
 assert.equal(nextCycleInstant({weekdays:[1],generationTime:"09:00"},"Europe/London",now),"2026-03-30T08:00:00.000Z");
 assert.throws(()=>configureCycle({postsPerWeek:2,weekdays:[1,1]},project(),now),/distinct weekday/);
});
test("weekly reservation creates one unapproved draft per slot and advances beyond downtime",()=>{
 const owner=project();
 owner.generationCycle=configureCycle({enabled:true,postsPerWeek:1,weekdays:[1],generationTime:"09:00",leadDays:2},owner,new Date("2026-12-01T10:00:00Z"));
 const data:StoreData={projects:[owner],jobs:[]};
 const now=new Date("2026-12-07T09:00:01Z");
 const first=reserveCycleDraft(data,owner.id,now);
 assert.ok(first);assert.equal(data.jobs.length,1);assert.equal(first.job.publication.status,"unapproved");assert.equal(first.job.stages.review.status,"invalidated");
 assert.equal(first.job.publication.requestedDate,"2026-12-09");assert.equal(first.job.useOpenAI,true);
 assert.equal(reserveCycleDraft(data,owner.id,now),null);assert.equal(data.jobs.length,1);
 first.job.outcome="review_required";data.jobs[0].outcome="review_required";
 owner.generationCycle!.nextRunAt="2026-11-01T09:00:00Z";
 assert.equal(reserveCycleDraft(data,owner.id,now),null);assert.equal(data.jobs.length,1);assert.match(owner.generationCycle!.lastError!,/skipped/);
});
test("topic exhaustion pauses generation without duplicating articles",()=>{
 const owner=project();owner.siteIntelligence!.enabled=false;owner.editorial!.keywords[0].topics=["Already written"];
 owner.generationCycle=configureCycle({enabled:true,weekdays:[1]},owner,new Date("2026-12-01T10:00:00Z"));
 const previous=newJob(owner,"Already written","");previous.outcome="draft";
 const data:StoreData={projects:[owner],jobs:[previous]};
 assert.equal(reserveCycleDraft(data,owner.id,new Date("2026-12-07T09:00:01Z")),null);
 assert.equal(owner.generationCycle!.enabled,false);assert.equal(data.jobs.length,1);
});
test("keyword report counts complete phrases and records contextual pillar links",()=>{
 const owner=project(),job=newJob(owner,"Choosing a booking system","");
 job.editorial=articleBrief(owner,job.topic);job.articleHtml='<h2>Booking system selection</h2><p>A booking system helps appointments. Rebooking systems are different.</p><a href="/booking">Compare booking systems</a>';job.seo.title="Booking system choices";
 const report=keywordReport(owner,job);
 assert.equal(report.primary.count,2);assert.equal(report.primary.inTitle,true);assert.equal(report.primary.inHeadings,true);assert.equal(report.missingPillars.length,0);assert.equal(report.internalLinks[0].pillarId,"booking");
 assert.throws(()=>configureEditorial({pillars:[{id:"bad",title:"Bad",url:"https://other.example/service",anchorText:"bad",keywords:[]}]},owner),/own website/);
});
test("editorial renderer places inline figures by heading ID and excludes cover duplication",()=>{
 process.env.PREVIEW_SIGNING_SECRET="test-signing-key";
 const owner=project(),job=newJob(owner,"Topic","");job.editorial=articleBrief(owner,job.topic);
 job.articleHtml="<h1>Title</h1><h2>First</h2><p>First body.</p><h3>Detail</h3><p>Detail.</p><h2>Second</h2><p>Second body.</p><h2>Third</h2><p>Third body.</p>";
 const plan=imagePlan(job);assert.equal(plan.length,3);assert.equal(plan[1].sectionId,"section-3");
 job.images=plan.map((slot,index)=>({id:"img-"+index,mimeType:"image/png",encoding:"base64",data:"eA==",filename:"x.png",alt:"A safe image",prompt:"test",...slot}));
 const html=renderArticleHtml(job,{imageUrls:{"img-0":"https://example.com/cover.png","img-1":"https://example.com/inline1.png","img-2":"https://example.com/inline2.png"}});
 assert.equal((html.match(/<figure/g)||[]).length,2);assert.doesNotMatch(html,/cover.png|<h1/);assert.match(html,/id="section-3"/);
 assert.doesNotMatch(renderArticleHtml(job,{imageUrls:{}}),/\/api\/jobs\//);
});
