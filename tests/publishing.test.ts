import assert from "node:assert/strict";
import test from "node:test";
import type { Db } from "mongodb";
import type { ProjectProfile } from "../lib/types";
import { newJob } from "../lib/engine";
import { advanceJob } from "../lib/workflow";
import { buildBlogDocument } from "../lib/blog-document";
import { approvePublication } from "../lib/publication-approval";
import { deliverToDestination, destinationFingerprint } from "../lib/destination";
import { reviewCallback, verifyReviewCallback } from "../lib/review-token";
import { authorizedTelegramUser, validTelegramSecret } from "../lib/telegram-actions";
import { configureProject } from "../lib/projects";
import { publicProject, projectUri } from "../lib/connections";
import { createPreviewToken, verifyPreviewToken } from "../lib/preview-token";
process.env.ENABLE_PUBLICATION_RUNNER = "true";
process.env.PROJECT_CONNECTION_SECRET = "test-connection-secret-that-is-long-enough";
process.env.PREVIEW_SIGNING_SECRET = "test-preview-secret";
process.env.TEST_DESTINATION_URI = "mongodb://localhost:27017/test_destination";
function owner(): ProjectProfile {
  return configureProject({name: "Test Site", brand: "Test", siteUrl: "https://example.com", uriEnv: "TEST_DESTINATION_URI", publisher: {adapter: "successvan-mongodb", enabled: true, destination: "Test destination"}, publicationTimezone: "UTC"});
}
async function approved() {
  const project = owner(), job = newJob(project, "A useful article", "2030-01-02");
  for (const stage of ["outline", "content", "image", "review"] as const) await advanceJob(job, project, stage, "approve");
  approvePublication(job, project, new Date("2029-01-01"));
  job.publication.destinationFingerprint = destinationFingerprint(project);
  return {project, job};
}
function fakeDatabase() {
  const documents = new Map<string, Record<string, unknown>>();
  const collection = {
    async findOne(query: Record<string, unknown>) {
      if (query._id) return documents.get(String(query._id)) || null;
      return [...documents.values()].find(doc => doc.slug === query.slug) || null;
    },
    async updateOne(query: Record<string, unknown>, operation: {$setOnInsert?: Record<string, unknown>; $set?: Record<string, unknown>}) {
      const key = String(query._id);
      if (operation.$setOnInsert && !documents.has(key)) documents.set(key, structuredClone(operation.$setOnInsert));
      if (operation.$set && documents.has(key)) Object.assign(documents.get(key)!, operation.$set);
      return {matchedCount: 1};
    },
  };
  return {documents, databaseFor: async () => ({collection: () => collection}) as unknown as Db};
}
test("Success Van document maps headings, SEO, FAQs, canonical URL and reading metadata", async () => {
  const {project,job} = await approved();
  const blog = buildBlogDocument(project,job);
  assert.equal(blog.status, "draft");
  assert.ok(blog.content.headings.length >= 3);
  assert.equal(blog.content.headings[0].level, 2);
  assert.equal(blog.content.faqs.length, 3);
  assert.match(blog.content.compiledHtml, /Frequently asked questions/);
  assert.equal(blog.seo.seoTitle,job.seo.title);
  assert.match(blog.seo.canonicalUrl, /^https:\/\/example.com\/blog\//);
  assert.ok(blog.wordCount > 50);
  assert.ok(blog.readingTime > 0);
});
test("approved schedule is delivered once, then the worker publishes the same destination record", async () => {
  const {project,job} = await approved(); const database = fakeDatabase();
  const first = await deliverToDestination(project,job,new Date("2029-01-01"),database);
  assert.equal(first.simulation,false); assert.equal(job.publication.runStatus,"scheduled");
  const externalId = job.publication.externalId;
  await deliverToDestination(project,job,new Date("2029-01-01"),database);
  assert.equal(database.documents.size,1);
  await deliverToDestination(project,job,new Date("2030-01-03"),database);
  assert.equal(job.publication.runStatus,"published"); assert.equal(job.publication.externalId,externalId);
  assert.equal(database.documents.size,1);
  assert.equal([...database.documents.values()][0].status,"published");
});
test("unapproved, changed-content and changed-destination drafts cannot reach a destination", async () => {
  for (const change of ["approval","content","destination"]) {
    const {project,job} = await approved(); const database = fakeDatabase();
    if (change === "approval") job.publication.status = "unapproved";
    if (change === "content") job.articleHtml += "changed";
    if (change === "destination") project.connection!.databaseName = "another_project";
    await assert.rejects(() => deliverToDestination(project,job,new Date(),database));
    assert.equal(database.documents.size,0);
  }
});
test("Telegram callback signature binds the content, project, date, time and review revision", async () => {
  const {project,job} = await approved();
  const value = reviewCallback(job,project,"a");
  assert.ok(Buffer.byteLength(value) <= 64);
  assert.ok(verifyReviewCallback(value,job,project));
  job.publication.requestedDate = "2030-02-02";
  assert.equal(verifyReviewCallback(value,job,project),false);
  assert.equal(verifyReviewCallback(value.replace(/^a/,"r"),job,project),false);
});
test("Telegram approvals require both configured chat and permitted user", () => {
  process.env.TELEGRAM_CHAT_ID = "123";
  delete process.env.TELEGRAM_APPROVER_USER_IDS;
  const update = {update_id: 1,callback_query:{id:"x",from:{id:123},message:{message_id:1,chat:{id:123,type:"private"}}}};
  assert.ok(authorizedTelegramUser(update));
  assert.equal(authorizedTelegramUser({...update,callback_query:{...update.callback_query,from:{id:456}}}),false);
  process.env.TELEGRAM_CHAT_ID = "-100";
  assert.equal(authorizedTelegramUser({...update,callback_query:{...update.callback_query,message:{message_id:1,chat:{id:-100,type:"group"}}}}),false);
  process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook";
  assert.equal(validTelegramSecret("wrong"),false); assert.ok(validTelegramSecret("test-webhook"));
});
test("project credentials are encrypted and never returned by project APIs", () => {
  const project = configureProject({name:"Site",brand:"Site",siteUrl:"https://example.com",databaseUri:"mongodb://user:private-password@localhost:27017/site"});
  assert.doesNotMatch(project.connection!.uriEncrypted!,/private-password/);
  assert.match(projectUri(project),/private-password/);
  assert.doesNotMatch(JSON.stringify(publicProject(project)),/private-password|uriEncrypted/);
  assert.ok(publicProject(project).connectionConfigured);
});
test("malformed preview tokens and tokens with appended segments fail closed", () => {
  const token = createPreviewToken("article-id");
  assert.ok(verifyPreviewToken("article-id",token));
  assert.equal(verifyPreviewToken("article-id",token+".extra"),false);
  assert.equal(verifyPreviewToken("article-id","article-id.NaN.signature"),false);
});
test("delivered articles cannot be regenerated", async () => {
  const {project,job} = await approved(); job.publication.runStatus = "scheduled";
  await assert.rejects(() => advanceJob(job,project,"content","regenerate"),/locked/);
});

test("global publishing switch blocks even an otherwise approved destination delivery", async () => {
  const {project,job} = await approved(); const database = fakeDatabase();
  process.env.ENABLE_PUBLICATION_RUNNER = "false";
  try {await assert.rejects(() => deliverToDestination(project,job,new Date(),database),/globally disabled/); assert.equal(database.documents.size,0);}
  finally {process.env.ENABLE_PUBLICATION_RUNNER = "true";}
});

test("MongoDB image storage uses the project's own media collection and permanent article URL", async()=>{
  const {project,job}=await approved();
  project.connection!.mediaStorage="mongodb";
  job.images=[{id:"image-1",mimeType:"image/png",encoding:"base64",filename:"cover.png",alt:"A service workspace",prompt:"test",data:Buffer.from("test-image-bytes").toString("base64")}];
  const writes: Array<{collection:string;record:Record<string,unknown>}> = [];
  const db={collection:(collection:string)=>({updateOne:async (_filter:unknown,operation:{$setOnInsert:Record<string,unknown>})=>{writes.push({collection,record:operation.$setOnInsert});}})} as unknown as Db;
  const {uploadMedia}=await import("../lib/destination");
  const media=await uploadMedia(project,job,db);
  assert.equal(writes.length,1);
  assert.equal(writes[0].collection,"blog_media");
  assert.equal(writes[0].record.generatorJobId,job.id);
  assert.equal(writes[0].record.mimeType,"image/png");
  assert.match(media.featuredImage,/^https:\/\/example.com\/api\/blog\/media\/[a-f0-9]{24}$/);
});
