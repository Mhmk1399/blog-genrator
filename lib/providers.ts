import { readResponseStream } from "./openai-stream";
import {analyzeSiteWithAI,planArticlesWithAI} from "./site-ai";
import type {ArticlePlan,ExistingArticle,SiteAnalysis,SitePage} from "./types";
import { sanitizeArticleHtml } from "./article-html";
import { randomUUID } from "node:crypto";
import { generateContent, generateImage, slugify } from "./engine";
import { configureEditorial, defaultEditorial } from "./editorial";
import type { EditorialSettings, GeneratedImage, OutlineSection, ProjectProfile } from "./types";

export interface GeneratedContent {
  articleHtml: string;
  faqs: Array<{ question: string; answer: string }>;
  seo: { title: string; description: string; slug: string };
}

export interface GenerationProvider {
  readonly name: string;
  suggestStrategy?(project: ProjectProfile): Promise<EditorialSettings>;
  analyzeSite?(project:ProjectProfile,pages:SitePage[],articles:ExistingArticle[]):Promise<SiteAnalysis>;
  planArticles?(project:ProjectProfile,articles:ExistingArticle[],topic:string,automatic:boolean):Promise<ArticlePlan[]>;
  generateOutline?(project: ProjectProfile, topic: string): Promise<OutlineSection[]>;
  generateContent(project: ProjectProfile, topic: string, outline: OutlineSection[]): Promise<GeneratedContent>;
  generateImage(project: ProjectProfile, topic: string, revision: number): Promise<GeneratedImage>;
}

export class LocalGenerationProvider implements GenerationProvider {
  readonly name = "local";
  async generateContent(project: ProjectProfile, topic: string, outline: OutlineSection[]) {
    return generateContent(project, topic, outline);
  }
  async generateImage(project: ProjectProfile, topic: string, revision: number): Promise<GeneratedImage> {
    return generateImage(project, topic, revision);
  }
}

type Fetcher = typeof fetch;

export interface OpenAIProviderOptions {
  apiKey: string;
  textModel: string;
  imageModel: string;
  timeoutMs?: number;
  fetcher?: Fetcher;
}

function boundedTimeout(value = 30_000) {
  if (!Number.isFinite(value)) return 30_000;
  return Math.max(5_000, Math.min(120_000, value));
}

function responseText(payload: unknown) {
  if (!payload || typeof payload !== "object") throw new Error("OpenAI text response was not an object");
  const direct = (payload as { output_text?: unknown }).output_text;
  if (typeof direct === "string" && direct) return direct;
  const output = (payload as { output?: Array<{ content?: Array<{ type?: string; text?: unknown }> }> }).output;
  for (const item of output || []) for (const content of item.content || []) {
    if (content.type === "output_text" && typeof content.text === "string") return content.text;
  }
  throw new Error("OpenAI text response did not contain output text");
}

function validateContent(value: unknown, topic: string): GeneratedContent {
  if (!value || typeof value !== "object") throw new Error("Generated content was not an object");
  const content = value as Partial<GeneratedContent>;
  if (typeof content.articleHtml !== "string" || content.articleHtml.length < 100 || content.articleHtml.length > 100_000) throw new Error("Generated article length was outside safe bounds");
  if (!Array.isArray(content.faqs) || content.faqs.length > 12 || content.faqs.some((faq) => !faq || typeof faq.question !== "string" || typeof faq.answer !== "string")) throw new Error("Generated FAQs had an invalid shape");
  if (!content.seo || typeof content.seo.title !== "string" || typeof content.seo.description !== "string") throw new Error("Generated SEO metadata had an invalid shape");
  return {
    articleHtml: sanitizeArticleHtml(content.articleHtml),
    faqs: content.faqs,
    seo: { title: content.seo.title.slice(0, 120), description: content.seo.description.slice(0, 180), slug: slugify(content.seo.slug || topic) },
  };
}

export class OpenAIGenerationProvider implements GenerationProvider {
  readonly name = "openai";
  private readonly fetcher: Fetcher;
  private readonly timeoutMs: number;
  constructor(private readonly options: OpenAIProviderOptions) {
    if (!options.apiKey) throw new Error("OpenAI provider requires an API key");
    if (!options.textModel || !options.imageModel) throw new Error("OpenAI provider requires configured models");
    this.fetcher = options.fetcher || fetch;
    this.timeoutMs = boundedTimeout(options.timeoutMs);
  }

  private async request(url: string, body: object) {
    let response: Response;
    try {response = await this.fetcher(url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.options.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(url.endsWith("/responses") ? {...body,stream:true} : body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });} catch (error) {
      if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) throw new Error("OpenAI generation timed out. Retry this stage; completed work remains saved.");
      throw new Error("OpenAI connection was interrupted. Retry this stage; completed work remains saved.");
    }
    if (!response.ok) throw new Error(`OpenAI request failed (${response.status})`);
    if(response.headers.get("content-type")?.includes("text/event-stream")) return readResponseStream(response);
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 15_000_000) throw new Error("OpenAI response exceeded the size limit");
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > 15_000_000) throw new Error("OpenAI response exceeded the size limit");
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error("OpenAI response was not valid JSON");
    }
  }

  async suggestStrategy(project: ProjectProfile): Promise<EditorialSettings> {
    const pillars = project.editorial?.pillars || [];
    if (!pillars.length) throw new Error("Add and save the project's pillar pages before asking AI for keyword suggestions");
    const payload = await this.request("https://api.openai.com/v1/responses", {
      model: this.options.textModel,
      ...(/^(?:o[1-9]|gpt-[5-9])/.test(this.options.textModel) ? {reasoning:{effort:process.env.OPENAI_REASONING_EFFORT || "low"}} : {}),
      input: ["Create 4 to 6 distinct useful editorial keyword clusters for "+project.brand+". Audience: "+project.audience+". Language: "+project.language+".",
        "These are editorial suggestions, not measured keyword-volume or competition data. No fabricated search metrics.",
        "Every cluster needs a specific primary phrase, natural supporting terms, intent, 4 distinct useful article topics and relevant pillar IDs from the list. Avoid near-duplicate topics and mass keyword variations.",
        "Approved facts: "+project.approvedFacts.join("; "),"Registered pillar pages: "+JSON.stringify(pillars)].join("\n"),
      max_output_tokens:4000,
      text:{format:{type:"json_schema",name:"editorial_strategy",strict:true,schema:{
        type:"object",additionalProperties:false,required:["keywords"],properties:{
          keywords:{type:"array",maxItems:8,items:{type:"object",additionalProperties:false,required:["id","primary","secondary","intent","pillarIds","topics"],properties:{
            id:{type:"string"},primary:{type:"string"},secondary:{type:"array",items:{type:"string"}},intent:{type:"string",enum:["informational","commercial","comparison","transactional"]},
            pillarIds:{type:"array",items:{type:"string",enum:pillars.map(page=>page.id)}},topics:{type:"array",items:{type:"string"}},
          }}},
        },
      }}},
    });
    const parsed=JSON.parse(responseText(payload));
    return configureEditorial({...defaultEditorial(),...project.editorial,keywords:parsed.keywords},project);
  }

  private research = async (name:string,input:string,schema:Record<string,unknown>,maxTokens:number) => {
    const payload=await this.request("https://api.openai.com/v1/responses",{
      model:this.options.textModel,
      ...(/^(?:o[1-9]|gpt-[5-9])/.test(this.options.textModel)?{reasoning:{effort:process.env.OPENAI_REASONING_EFFORT||"low"}}:{}),
      input,max_output_tokens:maxTokens,text:{format:{type:"json_schema",name,strict:true,schema}},
    });
    return JSON.parse(responseText(payload)) as unknown;
  };
  async analyzeSite(project:ProjectProfile,pages:SitePage[],articles:ExistingArticle[]){return analyzeSiteWithAI(project,pages,articles,this.research);}
  async planArticles(project:ProjectProfile,articles:ExistingArticle[],topic:string,automatic:boolean){return planArticlesWithAI(project,articles,topic,automatic,this.research);}

  async generateOutline(project: ProjectProfile, topic: string): Promise<OutlineSection[]> {
    const payload = await this.request("https://api.openai.com/v1/responses", {
      model: this.options.textModel,
      ...(/^(?:o[1-9]|gpt-[5-9])/.test(this.options.textModel) ? {reasoning: {effort: process.env.OPENAI_REASONING_EFFORT || "low"}} : {}),
      input: `${project.systemPrompt}\n${project.articlePrompt}\nPlan an original article in ${project.language} for ${project.audience}. Brand: ${project.brand}. Topic: ${topic}. Approved facts: ${project.approvedFacts.join("; ")}. Return 4–8 specific headings with a distinct reader goal for each.`,
      max_output_tokens: 2000,
      text: {format: {type: "json_schema", name: "article_outline", strict: true, schema: {
        type: "object", additionalProperties: false, required: ["sections"], properties: {
          sections: {type: "array", minItems: 3, maxItems: 10, items: {type: "object", additionalProperties: false, required: ["heading", "goal"], properties: {heading: {type: "string"}, goal: {type: "string"}}}},
        },
      }}},
    });
    const sections = JSON.parse(responseText(payload)).sections;
    if (!Array.isArray(sections) || sections.length < 3 || sections.length > 10 || sections.some(item => typeof item?.heading !== "string" || typeof item?.goal !== "string" || item.heading.length > 300 || item.goal.length > 1000)) throw new Error("Generated outline had an invalid shape");
    return sections;
  }

  async generateContent(project: ProjectProfile, topic: string, outline: OutlineSection[]) {
    const payload = await this.request("https://api.openai.com/v1/responses", {
      model: this.options.textModel,
      ...(/^(?:o[1-9]|gpt-[5-9])/.test(this.options.textModel) ? {reasoning: {effort: process.env.OPENAI_REASONING_EFFORT || "low"}} : {}),
      input: `${project.systemPrompt}\n${project.articlePrompt}\nLanguage: ${project.language}\nAudience: ${project.audience}\nBrand: ${project.brand}\nApproved facts only: ${project.approvedFacts.join("; ")}\nTopic: ${topic}\nOutline: ${JSON.stringify(outline)}`,
      max_output_tokens: 8_000,
      text: { format: { type: "json_schema", name: "blog_draft", strict: true, schema: {
        type: "object", additionalProperties: false, required: ["articleHtml", "faqs", "seo"],
        properties: {
          articleHtml: { type: "string" },
          faqs: { type: "array", maxItems: 12, items: { type: "object", additionalProperties: false, required: ["question", "answer"], properties: { question: { type: "string" }, answer: { type: "string" } } } },
          seo: { type: "object", additionalProperties: false, required: ["title", "description", "slug"], properties: { title: { type: "string" }, description: { type: "string" }, slug: { type: "string" } } },
        },
      } } },
    });
    return validateContent(JSON.parse(responseText(payload)), topic);
  }

  async generateImage(project: ProjectProfile, topic: string, revision: number): Promise<GeneratedImage> {
    const prompt = `${project.imageStyle}; ${topic}; no text or logos; revision ${revision}`.slice(0, 4_000);
    const payload = await this.request("https://api.openai.com/v1/images/generations", {
      model: this.options.imageModel, prompt, size: "1536x1024", quality: "medium", output_format: "webp", output_compression: 85, n: 1,
    });
    const item = (payload as { data?: Array<{ b64_json?: unknown }> }).data?.[0];
    if (!item || typeof item.b64_json !== "string") throw new Error("OpenAI image response did not contain base64 image data");
    if (item.b64_json.length > 14_000_000) throw new Error("Generated image response exceeded the size limit");
    const bytes = Buffer.from(item.b64_json, "base64");
    if (!bytes.length || bytes.length > 10_000_000) throw new Error("Generated image size was outside safe bounds");
    return { id: randomUUID(), mimeType: "image/webp", encoding: "base64", filename: `${slugify(topic)}.webp`, alt: topic, prompt, data: item.b64_json };
  }
}

export function generationProvider(project: ProjectProfile, useOpenAI?: boolean): GenerationProvider {
  if (useOpenAI === false || (useOpenAI === undefined && process.env.GENERATION_PROVIDER !== "openai")) return new LocalGenerationProvider();
  return new OpenAIGenerationProvider({
    apiKey: process.env.OPENAI_API_KEY || "",
    textModel: project.textModel === "local-editorial-v1" ? process.env.OPENAI_TEXT_MODEL || "" : project.textModel,
    imageModel: project.imageModel === "local-svg-v1" ? process.env.OPENAI_IMAGE_MODEL || "" : project.imageModel,
    timeoutMs: Number(process.env.OPENAI_TIMEOUT_MS || 30_000),
  });
}
