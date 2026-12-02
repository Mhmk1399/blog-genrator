import assert from "node:assert/strict";
import test from "node:test";
import { completeDraft } from "../lib/generation-runner";
import { LocalGenerationProvider, OpenAIGenerationProvider } from "../lib/providers";
import { configureProject } from "../lib/projects";
import { newJob } from "../lib/engine";
const project = ()=>configureProject({name:"Test",brand:"Test",siteUrl:"https://example.com",textModel:"local-editorial-v1",imageModel:"local-svg-v1"});
test("image retry retains generated article and retries only unfinished work",async()=>{
  const owner=project(),job=newJob(owner,"Reliable generation","");job.outcome="generating";
  const local=new LocalGenerationProvider();let contentCalls=0,imageCalls=0;
  const provider={name:"test",generateContent:async(...args:Parameters<typeof local.generateContent>)=>{contentCalls++;return local.generateContent(...args);},generateImage:async(...args:Parameters<typeof local.generateImage>)=>{imageCalls++;if(imageCalls===1)throw new Error("Temporary image failure");return local.generateImage(...args);}};
  await assert.rejects(()=>completeDraft(job,owner,provider,async()=>undefined),/Temporary image failure/);
  assert.ok(job.articleHtml);
  assert.equal(job.stages.content.status,"pending");
  const text=job.articleHtml;job.outcome="failed";job.error="Temporary image failure";
  await completeDraft(job,owner,provider,async()=>undefined);
  assert.equal(contentCalls,1);assert.equal(imageCalls,2);assert.equal(job.articleHtml,text);
  assert.equal(job.error,undefined);assert.equal(job.stages.review.status,"pending");
});
test("content failure does not approve an empty stage or repeat a completed AI outline",async()=>{
  const owner=project(),job=newJob(owner,"Reliable generation","");
  const local=new LocalGenerationProvider();let outlines=0,contents=0;
  const provider={name:"test",generateOutline:async()=>{outlines++;return job.outline;},generateContent:async(...args:Parameters<typeof local.generateContent>)=>{contents++;if(contents===1)throw new Error("Interrupted");return local.generateContent(...args);},generateImage:local.generateImage.bind(local)};
  await assert.rejects(()=>completeDraft(job,owner,provider,async()=>undefined),/Interrupted/);
  assert.equal(job.stages.outline.status,"pending");
  await completeDraft(job,owner,provider,async()=>undefined);
  assert.equal(outlines,1);assert.equal(contents,2);assert.ok(job.articleHtml);
});
test("OpenAI connection errors return an actionable safe message",async()=>{
  const provider=new OpenAIGenerationProvider({apiKey:"private-key",textModel:"gpt-test",imageModel:"image-test",fetcher:(async()=>{throw new TypeError("fetch failed");}) as typeof fetch});
  await assert.rejects(()=>provider.generateContent(project(),"topic",[]),/OpenAI connection was interrupted.*Retry this stage/);
});
