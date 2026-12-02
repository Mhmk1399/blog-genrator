import assert from "node:assert/strict";
import test from "node:test";
import { ingestDotRequests } from "../lib/dot-ingest";
import { newJob } from "../lib/engine";
import { approvePublication } from "../lib/publication-approval";
import { LocalGenerationProvider, OpenAIGenerationProvider } from "../lib/providers";
import { MockPublicationAdapter, runApprovedPublication } from "../lib/publisher";
import { sendTelegramReport } from "../lib/telegram";
import type { ProjectProfile, StoreData } from "../lib/types";
import { advanceJob } from "../lib/workflow";
import { authorizeDirectCaller } from "../lib/caller-auth";
import { createDirectDrafts } from "../lib/direct-generation";

test("a draft without a requested date stays unscheduled even after editorial review", async () => {
  const owner = project();
  const job = newJob(owner, "An undated article", "");
  for (const stage of ["outline", "content", "image"] as const) await advanceJob(job, owner, stage, "approve");
  assert.equal(job.stages.review.status, "pending");
  assert.equal(job.publication.requestedDate, "");
  await advanceJob(job, owner, "review", "approve");
  assert.throws(() => approvePublication(job, owner), /publication date/i);
  assert.equal(job.publication.scheduledFor, undefined);
  assert.equal(job.publication.active, false);
});

test("article and image prompts resolve against the selected project without changing its defaults", async () => {
  const owner = project({ articlePrompt: "Write about {{topic}} for {{brand}}", imageStyle: "Palette for {{brand}}" });
  const job = newJob(owner, "Digital growth", "2030-01-02");
  job.imagePrompt = "Illustrate {{topic}} for {{audience}}";
  for (const stage of ["outline", "content", "image"] as const) {
    await advanceJob(job, owner, stage, "approve");
  }
  assert.match(job.articleHtml, /Write about Digital growth for Example Brand/);
  assert.match(job.images[0].prompt, /Palette for Example Brand/);
  assert.match(job.images[0].prompt, /Illustrate Digital growth for operators/);
  assert.equal(owner.imageStyle, "Palette for {{brand}}");
  assert.equal(job.stages.review.status, "pending");
  assert.equal(job.publication.status, "unapproved");
});

function project(overrides: Partial<ProjectProfile> = {}): ProjectProfile {
  return {
    id: "project-1", name: "Example", siteUrl: "https://example.com/", brand: "Example Brand",
    audience: "operators", language: "English", approvedFacts: ["Fact one"], systemPrompt: "Be accurate",
    articlePrompt: "Use plain language", imageStyle: "editorial", textModel: "local-editorial-v1",
    imageModel: "local-svg-v1", publisher: { adapter: "mock", enabled: false, destination: "" }, telegramEnabled: false,
    publicationTimezone: "UTC", publicationTime: "09:00", createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z", ...overrides,
  };
}

async function completedJob() {
  const owner = project();
  const job = newJob(owner, "Safe operations", "2030-01-02", "delivery-1");
  await advanceJob(job, owner, "outline", "approve");
  await advanceJob(job, owner, "content", "approve");
  await advanceJob(job, owner, "image", "approve");
  await advanceJob(job, owner, "review", "approve");
  return { owner, job };
}

test("stage approvals produce an unpublished draft and reasoned score", async () => {
  const { job } = await completedJob();
  assert.equal(job.outcome, "draft");
  assert.equal(job.publication.status, "unapproved");
  assert.ok(job.score && job.score.total > 0);
  assert.match(job.score!.reasons.join(" "), /not an AI-authorship|Naturalness/i);
});

test("regeneration invalidates downstream work and publication approval", async () => {
  const { owner, job } = await completedJob();
  approvePublication(job, owner, new Date("2029-01-01T00:00:00.000Z"));
  await advanceJob(job, owner, "content", "regenerate");
  assert.equal(job.stages.image.status, "invalidated");
  assert.equal(job.stages.review.status, "invalidated");
  assert.equal(job.publication.status, "invalidated");
});

test("publication approval never activates and rejects elapsed dates", async () => {
  const { owner, job } = await completedJob();
  const approved = approvePublication(job, owner, new Date("2029-01-01T00:00:00.000Z"));
  assert.equal(approved.job.publication.active, false);
  assert.equal(approved.job.publication.scheduledFor, "2030-01-02T09:00:00.000Z");
  job.publication.requestedDate = "2028-01-01";
  const stale = approvePublication(job, owner, new Date("2029-01-01T00:00:00.000Z"));
  assert.equal(stale.job.publication.status, "date-required");
  assert.match(stale.error || "", /fresh desiredPublicationDate/);
});

test("Dot ingestion isolates requests and is idempotent per project/delivery", () => {
  const data: StoreData = { projects: [project()], jobs: [] };
  const requests = [
    { projectId: "project-1", deliveryId: "d-1", prompt: "Topic A", desiredPublicationDate: "2030-01-02" },
    { projectId: "missing", deliveryId: "d-2", prompt: "Topic B", desiredPublicationDate: "2030-01-03" },
  ];
  const first = ingestDotRequests(data, requests);
  const replay = ingestDotRequests(data, [requests[0]]);
  assert.ok("idempotent" in first[0]);
  assert.equal(first[0].idempotent, false);
  assert.ok("error" in first[1]);
  assert.match(first[1].error || "", /not found/);
  assert.ok("idempotent" in replay[0]);
  assert.equal(replay[0].idempotent, true);
  assert.equal(data.jobs.length, 1);
});

test("Telegram uses mocked network and never sends article body", async () => {
  const { owner, job } = await completedJob();
  owner.telegramEnabled = true;
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "test-chat";
  process.env.ENABLE_TELEGRAM_DELIVERY = "true";
  process.env.APP_URL = "https://app.example";
  process.env.PREVIEW_SIGNING_SECRET = "test-preview-secret";
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return Response.json({ ok: true });
  }) as typeof fetch;
  const result = await sendTelegramReport(owner, job, mockFetch);
  assert.equal(result.status, "sent");
  const messageBody = String(calls[0].init?.body);
  assert.match(messageBody, /private draft report/i);
  assert.doesNotMatch(messageBody, /<article>/);
  assert.equal(calls.length, 1 + job.images.length);
});

test("OpenAI provider validates mocked Responses and Images API payloads", async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const article = {
    articleHtml: `<article><h1>Safe operations</h1><p>${"Useful specific content. ".repeat(8)}</p></article>`,
    faqs: [{ question: "What matters?", answer: "Verified facts and review." }],
    seo: { title: "Safe operations", description: "A specific description for safe operations and careful review.", slug: "safe-operations" },
  };
  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    if (String(url).endsWith("/responses")) {
      return new Response(JSON.stringify({ output: [{ content: [{ type: "output_text", text: JSON.stringify(article) }] }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from("mock-png-bytes").toString("base64") }] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const provider = new OpenAIGenerationProvider({ apiKey: "test-key", textModel: "gpt-test", imageModel: "gpt-image-test", fetcher: mockFetch });
  const content = await provider.generateContent(project(), "Safe operations", [{ heading: "Context", goal: "Explain" }]);
  const image = await provider.generateImage(project(), "Safe operations", 1);
  assert.equal(content.seo.slug, "safe-operations");
  assert.equal(image.encoding, "base64");
  assert.deepEqual(calls.map((call) => call.url), ["https://api.openai.com/v1/responses", "https://api.openai.com/v1/images/generations"]);
  assert.equal(calls[0].body.model, "gpt-test");
  assert.equal(calls[1].body.model, "gpt-image-test");
});

test("one-shot runner is approval-gated, windowed and idempotent", async () => {
  const { owner, job } = await completedJob();
  owner.publisher = { adapter: "mock", enabled: true, destination: "mock://configured-destination" };
  approvePublication(job, owner, new Date("2029-01-01T00:00:00.000Z"));
  const data: StoreData = { projects: [owner], jobs: [job] };
  const first = await runApprovedPublication(data, job.id, new MockPublicationAdapter(), new Date("2030-01-02T09:10:00.000Z"), 60);
  const replay = await runApprovedPublication(data, job.id, new MockPublicationAdapter(), new Date("2030-01-02T09:20:00.000Z"), 60);
  assert.equal(first.simulation, true);
  assert.equal(first.idempotent, false);
  assert.equal(replay.idempotent, true);
  assert.match(job.publication.externalId || "", /^mock-/);
});

test("runner fails closed when content changes or the allowed window expires", async () => {
  const changed = await completedJob();
  changed.owner.publisher = { adapter: "mock", enabled: true, destination: "mock://destination" };
  approvePublication(changed.job, changed.owner, new Date("2029-01-01T00:00:00.000Z"));
  changed.job.articleHtml += "changed";
  await assert.rejects(() => runApprovedPublication({ projects: [changed.owner], jobs: [changed.job] }, changed.job.id, new MockPublicationAdapter(), new Date("2030-01-02T09:10:00.000Z")), /changed after approval/);

  const expired = await completedJob();
  expired.owner.publisher = { adapter: "mock", enabled: true, destination: "mock://destination" };
  approvePublication(expired.job, expired.owner, new Date("2029-01-01T00:00:00.000Z"));
  await assert.rejects(() => runApprovedPublication({ projects: [expired.owner], jobs: [expired.job] }, expired.job.id, new MockPublicationAdapter(), new Date("2030-01-02T11:00:00.000Z"), 60), /window expired/);
});

test("direct callers are independently authenticated and project-scoped", () => {
  const registry = JSON.stringify({
    cheetahnova: { secret: "caller-one-secret", projectIds: ["project-1"] },
    second: { secret: "caller-two-secret", projectIds: ["project-2"] },
  });
  assert.deepEqual(authorizeDirectCaller("cheetahnova", "caller-one-secret", registry), { id: "cheetahnova", projectIds: ["project-1"] });
  assert.equal(authorizeDirectCaller("cheetahnova", "caller-two-secret", registry), null);
  assert.equal(authorizeDirectCaller("missing", "caller-one-secret", registry), null);
});

test("direct draft is mocked, idempotent, reviewable and never publication-approved", async () => {
  const owner = project({ id: "cheetah-project", telegramEnabled: true });
  const data: StoreData = { projects: [owner, project({ id: "other-project" })], jobs: [] };
  let reports = 0;
  const input = [{ projectId: owner.id, deliveryId: "request-1", prompt: "Digital growth", desiredPublicationDate: "2030-01-02" }];
  const dependencies = {
    providerFor: () => new LocalGenerationProvider(),
    report: async () => { reports += 1; return { status: "sent" as const }; },
  };
  const first = await createDirectDrafts(data, { id: "cheetahnova", projectIds: [owner.id] }, input, dependencies);
  const replay = await createDirectDrafts(data, { id: "cheetahnova", projectIds: [owner.id] }, input, dependencies);
  assert.equal(first[0].idempotent, false);
  assert.equal(first[0].outcome, "draft");
  assert.ok(first[0].seo && typeof first[0].seo === "object");
  assert.ok(first[0].score && typeof first[0].score === "object");
  assert.equal(data.jobs[0].publication.status, "unapproved");
  assert.equal(data.jobs[0].publication.active, false);
  assert.equal(replay[0].idempotent, true);
  assert.equal(reports, 1);

  const denied = await createDirectDrafts(data, { id: "second", projectIds: ["other-project"] }, input, dependencies);
  assert.match(String(denied[0].error), /not authorized/);
});
