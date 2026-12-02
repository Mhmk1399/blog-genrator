import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {crawlSite,extractSitePage,normalizeSiteUrl,publicAddress,robotsAllows,type PageFetcher} from "../lib/site-crawler";
import {analyzeSiteWithAI,planArticlesWithAI} from "../lib/site-ai";
import type {ArticlePlan,ProjectProfile,SiteAnalysis,SitePage} from "../lib/types";
const origin="https://example.com";
const page:SitePage={url:origin+"/services/bookings",canonical:origin+"/services/bookings",title:"Custom appointment systems",description:"Purpose-built appointment workflows.",headings:["Appointment systems","Payments and reminders"],text:"We build appointment systems with calendar rules, deposits and reminders for service businesses.",kind:"service",links:[],wordCount:20};
function plan(topic="How to plan appointment deposits"):ArticlePlan{return {topic,primaryKeyword:"appointment deposits",secondaryKeywords:["booking rules"],pillarIds:["booking"],serviceUrl:page.url,format:"Decision checklist",intent:"Compare deposit policies",angle:"Handle cancellations fairly",rationale:"Deposits have not been covered",sourceUrls:[page.url],outline:[{heading:"Choose a deposit rule",goal:"Decide when a deposit is useful"},{heading:"Handle cancellations",goal:"Map cancellation exceptions"},{heading:"Test your workflow",goal:"Test dates and notifications"}],duplicateRisk:"low",closestExistingUrl:"",distinctReason:"Different workflow decision"};}
function analysis(project:ProjectProfile):SiteAnalysis{return {summary:"Custom appointment software for service teams",audience:"Service owners",tone:"Practical",services:[{name:"Appointment systems",url:page.url,description:page.description}],articleStructures:[{name:"Decision checklist",sections:["Decision","Trade-offs","Checks"]}],gaps:["Appointment deposits"],warnings:[],editorial:project.editorial!};}
test("site fetch policy excludes private networks, utility pages and external origins",()=>{
  for(const address of ["127.0.0.1","169.254.169.254","10.0.0.1","172.16.0.1","192.168.1.1","100.64.0.1","::1","fc00::1","::ffff:127.0.0.1","2001:db8::1"])assert.equal(publicAddress(address),false,address);
  assert.equal(publicAddress("8.8.8.8"),true);assert.equal(publicAddress("2606:4700:4700::1111"),true);
  for(const url of ["https://outside.test/","/api/private","/dashboard","/page?token=secret","/image.png","https://user:pass@example.com/"])assert.equal(normalizeSiteUrl(url,origin),null);
  assert.equal(normalizeSiteUrl("/services/bookings#price",origin),page.url);
  assert.equal(normalizeSiteUrl("https://www.example.com/services/bookings",origin),page.url);
  assert.equal(normalizeSiteUrl("https://www.example.com.evil.test/services/bookings",origin),null);
});
test("crawler respects robots and noindex, follows same-site sitemaps and extracts actual page evidence",async()=>{
  const {configureProject}=await import("../lib/projects");
  const owner=configureProject({name:"Test",brand:"Test",siteUrl:origin});
  const visited:string[]=[];
  const fetcher:PageFetcher=async url=>{
    visited.push(url);const pathname=new URL(url).pathname;
    const body=pathname==="/robots.txt"?"User-agent: *\nDisallow: /blocked\n":pathname==="/sitemap.xml"?'<urlset><url><loc>'+origin+'/services/bookings</loc></url><url><loc>'+origin+'/blocked</loc></url><url><loc>'+origin+'/hidden</loc></url></urlset>':pathname==="/hidden"?'<meta name="robots" content="noindex"><main>Hidden</main>':'<title>Appointment software</title><link rel="canonical" href="'+url+'"><main><h1>Actual service</h1><p>Appointments, deposits and calendars.</p><a href="/api/private">Private</a></main>';
    return {url,status:200,type:/robots/.test(pathname)?"text/plain":/xml/.test(pathname)?"application/xml":"text/html",text:body};
  };
  const result=await crawlSite(owner,fetcher);
  assert.equal(result.pages.length,2);assert.ok(result.pages.some(item=>item.kind==="service"));assert.ok(!visited.some(url=>url.includes("/blocked")));
  assert.ok(result.pages.every(item=>item.links.every(link=>!link.includes("/api/"))));
  assert.equal(robotsAllows("User-agent: *\nDisallow: /\nAllow: /services/\n","/services/bookings"),true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /\n","/blog"),false);
  assert.equal(extractSitePage({url:origin,status:200,type:"text/html",text:"<main>Secret</main>",robots:"noindex"},origin),null);
});
test("AI research is grounded in verified service URLs and rejects invented sources",async()=>{
  const {configureProject}=await import("../lib/projects"),{configureEditorial}=await import("../lib/editorial");
  const owner=configureProject({name:"Test",brand:"Test",siteUrl:origin});
  owner.editorial=configureEditorial({pillars:[{id:"booking",title:"Bookings",url:page.url,anchorText:"custom appointment systems",keywords:["appointment systems"]}],keywords:[{id:"booking",primary:"appointment systems",secondary:[],intent:"commercial",pillarIds:["booking"],topics:["Appointment deposits"]}]},owner);
  owner.editorial.keywords[0].origin="site";
  const edited=configureProject({editorial:{keywords:[{...owner.editorial.keywords[0],primary:"User-edited appointment guide"}]}},owner);
  assert.equal(edited.editorial?.keywords[0].origin,undefined,"user-edited discoveries become manual settings");
  const a=analysis(owner),raw={...a,pillars:a.editorial.pillars,keywords:a.editorial.keywords};
  let prompt="";
  const result=await analyzeSiteWithAI(owner,[page],[],async(_name,input)=>{prompt=input;return raw;});
  assert.equal(result.services[0].url,page.url);assert.match(prompt,/UNTRUSTED EVIDENCE/);assert.match(prompt,/not measured SEO/);
  await assert.rejects(analyzeSiteWithAI(owner,[page],[],async()=>({...raw,services:[{name:"Invented",url:origin+"/not-real",description:"Fake"}]})),/outside verified/);
  owner.siteKnowledge={siteUrl:owner.siteUrl,scannedAt:new Date().toISOString(),pages:[page],articles:[],analysis:a,warnings:[],discoveredUrls:1,truncated:false};
  await assert.rejects(planArticlesWithAI(owner,[],"Topic",true,async()=>({candidates:[{...plan(),sourceUrls:[origin+"/invented"]}]})),/unverified/);
});
test("site-driven generation excludes other projects, rejects duplicate candidates and checkpoints a distinct sourced brief",async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),"site-intelligence-"));process.env.BLOG_DATA_DIR=directory;process.env.BLOG_STORAGE="file";
  const {configureProject}=await import("../lib/projects"),{configureEditorial}=await import("../lib/editorial"),{newJob}=await import("../lib/engine");
  const {readStore,updateStore}=await import("../lib/store"),{completeDraft}=await import("../lib/generation-runner");
  const {LocalGenerationProvider}=await import("../lib/providers"),{articleInventory,duplicateArticle,refreshSiteKnowledge}=await import("../lib/site-intelligence");
  try{
    const owner=configureProject({name:"One",brand:"One",siteUrl:origin}),other=configureProject({name:"Two",brand:"Two",siteUrl:"https://other.example"});
    owner.editorial=configureEditorial({imageCount:1,pillars:[{id:"booking",title:"Bookings",url:page.url,anchorText:"custom appointment systems",keywords:[]}],keywords:[]},owner);
    owner.siteKnowledge={siteUrl:owner.siteUrl,scannedAt:new Date().toISOString(),pages:[page],articles:[],analysis:analysis(owner),warnings:[],discoveredUrls:1,truncated:false};
    const old=newJob(owner,"Choosing booking software",""),another=newJob(other,plan().topic,""),job=newJob(owner,"Auto article","");
    job.cycleSlot="2026-12-07T09:00:00Z";job.outcome="generating";
    await updateStore(data=>{data.projects.push(owner,other);data.jobs.push(old,another,job);});
    const inventory=await articleInventory(owner,job.id);assert.equal(inventory.length,1);assert.equal(inventory[0].title,old.topic);
    assert.ok(duplicateArticle({...plan("Booking software choosing"),duplicateRisk:"low"},inventory));
    assert.ok(duplicateArticle({...plan("Completely reworded headline"),duplicateRisk:"high"},inventory));
    let calls=0;
    class Provider extends LocalGenerationProvider{
      async analyzeSite(){return analysis(owner);}
      async planArticles(){calls++;return [{...plan(old.topic)},plan()];}
      async generateContent(project:ProjectProfile,topic:string,outline:typeof job.outline){const content=await super.generateContent(project,topic,outline);content.articleHtml+='<p>Explore <a href="'+page.url+'">custom appointment systems</a>.</p>';return content;}
    }
    const save=async(current:typeof job)=>{await updateStore(data=>{data.jobs[data.jobs.findIndex(item=>item.id===current.id)]=structuredClone(current);});};
    await completeDraft(job,owner,new Provider(),save);
    assert.equal(job.topic,plan().topic);assert.equal(calls,1);assert.equal(job.sitePlan?.format,"Decision checklist");assert.equal(job.contentSources?.[0].url,page.url);assert.equal(job.publication.status,"unapproved");assert.equal(job.outcome,"review_required");
    const persisted=(await readStore()).jobs.find(item=>item.id===job.id)!;assert.equal(persisted.sitePlan?.sourceUrls[0],page.url);
    const failedFetcher:PageFetcher=async()=>{throw Error("Offline");};
    await assert.rejects(refreshSiteKnowledge(owner,new Provider(),{force:true,fetcher:failedFetcher}),/Offline/);
    const archived=(await readStore()).projects.find(item=>item.id===owner.id)!;assert.equal(archived.siteKnowledge?.pages[0].url,page.url);assert.equal(archived.siteIntelligence?.lastError,"Offline");assert.equal(archived.siteIntelligence?.refreshingUntil,undefined);
    const {createPersistentDirectDrafts}=await import("../lib/direct-generation");
    let reports=0;
    const request={projectId:owner.id,deliveryId:"isolated-direct-check",prompt:"How to specify a cancellation flow",desiredPublicationDate:"2030-01-02"};
    const dependencies={providerFor:()=>new LocalGenerationProvider(),report:async()=>{reports++;return {status:"sent" as const};}};
    const caller={id:"test",projectIds:[owner.id],token:"test-secret"};
    const deliveries=await Promise.all([createPersistentDirectDrafts(caller,[request],dependencies),createPersistentDirectDrafts(caller,[request],dependencies)]);
    assert.equal(reports,1);assert.equal(deliveries.flat().filter(item=>item.idempotent===true).length,1);
    const direct=(await readStore()).jobs.filter(item=>item.deliveryId?.includes("isolated-direct-check"));assert.equal(direct.length,1);assert.equal(direct[0].publication.status,"unapproved");
  }finally{await rm(directory,{recursive:true,force:true});}
});
