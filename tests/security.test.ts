import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { sanitizeArticleHtml } from "../lib/article-html";
import { generationProvider, OpenAIGenerationProvider } from "../lib/providers";
import type { ProjectProfile } from "../lib/types";

const maliciousHtml = `<article><h1>Title</h1><p>${"Useful content. ".repeat(12)}</p><a href="java&#x73;cript:alert(1)">Encoded</a><a href="jav&#9;ascript:alert(1)">Control</a><a href="data:text/html,test">Data</a><a href="//untrusted.example">Relative</a><svg onload="alert(1)"></svg><img src=x onerror="alert(1)"><script>alert(1)</script><iframe srcdoc="bad"></iframe><p onclick="alert(1)" style="color:red">Text</p></article>`;

function checkSanitized(html: string) {
  assert.doesNotMatch(html, /javascript:|java&#|data:text|href="\/\/|<script|<iframe|<svg|<img|onload|onerror|onclick|style=/i);
  assert.match(html, /<article><h1>Title<\/h1>/);
}

test("article HTML removes encoded script URLs, active elements and event attributes", () => {
  checkSanitized(sanitizeArticleHtml(maliciousHtml));
});

test("article HTML preserves editorial structure and safe links", () => {
  const html = '<article><section><h2>Section</h2><p><strong>Important</strong> <a href="https://example.com" title="Source">Source</a></p><ul><li>Item</li></ul></section></article>';
  assert.equal(sanitizeArticleHtml(html), html);
});

test("OpenAI output is sanitized before it becomes a draft", async () => {
  const provider = new OpenAIGenerationProvider({
    apiKey: "mock", textModel: "mock", imageModel: "mock",
    fetcher: (async () => Response.json({ output_text: JSON.stringify({
      articleHtml: maliciousHtml, faqs: [], seo: { title: "Title", description: "Description", slug: "title" },
    }) })) as typeof fetch,
  });
  const article = await provider.generateContent({ approvedFacts: [] } as unknown as ProjectProfile, "topic", []);
  checkSanitized(article.articleHtml);
});

test("local generation works without a key and OpenAI requires explicit opt-in", () => {
  const original = { provider: process.env.GENERATION_PROVIDER, key: process.env.OPENAI_API_KEY };
  try {
    process.env.GENERATION_PROVIDER = "local";
    delete process.env.OPENAI_API_KEY;
    const project = { textModel: "local-editorial-v1", imageModel: "local-svg-v1" } as ProjectProfile;
    assert.equal(generationProvider(project).name, "local");
    assert.equal(generationProvider(project, false).name, "local");
    assert.throws(() => generationProvider(project, true), /requires an API key/);
  } finally {
    for (const [key, value] of Object.entries({ GENERATION_PROVIDER: original.provider, OPENAI_API_KEY: original.key })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("example configuration contains no Telegram credential", () => {
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(example, /^TELEGRAM_BOT_TOKEN=$/m);
});
