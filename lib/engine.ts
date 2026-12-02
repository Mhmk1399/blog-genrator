import { createHash, randomUUID } from "node:crypto";
import type {
  EditorialScore,
  GeneratedImage,
  GenerationJob,
  OutlineSection,
  ProjectProfile,
  StageName,
} from "./types";

export const STAGES: StageName[] = ["outline", "content", "image", "review"];

export function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "article";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] || character);
}

export function generateOutline(project: ProjectProfile, topic: string, revision = 1): OutlineSection[] {
  const audience = project.audience || "readers";
  return [
    { heading: `${topic}: the essential context`, goal: `Orient ${audience} with approved facts only.` },
    { heading: `Practical options for ${topic}`, goal: "Compare realistic choices and trade-offs." },
    { heading: `A safe decision checklist`, goal: "Turn the article into a useful next step." },
    { heading: `What to verify before acting`, goal: `Close uncertainty without inventing claims (revision ${revision}).` },
  ];
}

export function generateContent(project: ProjectProfile, topic: string, outline: OutlineSection[]) {
  const facts = project.approvedFacts.filter(Boolean);
  const factText = facts.length
    ? `The approved project facts include ${facts.map(escapeHtml).join("; ")}.`
    : "No project-specific claim should be added until it is explicitly approved.";
  const sections = outline.map((section, index) => `
    <section>
      <h2>${escapeHtml(section.heading)}</h2>
      <p>${index === 0 ? `For ${escapeHtml(project.audience)}, this guide explains ${escapeHtml(topic)} in clear, practical terms.` : escapeHtml(section.goal)}</p>
      <p>${index === 0 ? factText : `Use this section to make a reasoned choice while staying within the verified information supplied by ${escapeHtml(project.brand)}.`}</p>
    </section>`).join("");
  const faqs = [
    { question: `What should I verify about ${topic}?`, answer: "Confirm the current facts, constraints, owner and intended outcome before acting." },
    { question: "How is this draft kept trustworthy?", answer: "Only approved project facts are treated as claims; unknowns remain explicit." },
    { question: "Can this be published automatically?", answer: "Only after project-level publishing is explicitly enabled and the final review is approved." },
  ];
  const title = `${topic}: a practical guide`;
  return {
    articleHtml: `<article><h1>${escapeHtml(title)}</h1><p>${escapeHtml(project.articlePrompt || project.systemPrompt || "A concise, evidence-aware draft.")}</p>${sections}</article>`,
    faqs,
    seo: {
      title,
      description: `A practical, review-first guide to ${topic} for ${project.audience}.`.slice(0, 155),
      slug: slugify(topic),
    },
  };
}

export function generateImage(project: ProjectProfile, topic: string, revision = 1): GeneratedImage {
  const prompt = `${project.imageStyle || "clean editorial illustration"}; topic: ${topic}; revision ${revision}`;
  const hue = parseInt(createHash("sha256").update(prompt).digest("hex").slice(0, 6), 16) % 360;
  const safeTopic = escapeHtml(topic).slice(0, 90);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 70% 30%)"/><stop offset="1" stop-color="hsl(${(hue + 70) % 360} 75% 55%)"/></linearGradient></defs><rect width="1200" height="630" fill="url(#g)"/><circle cx="980" cy="120" r="210" fill="white" opacity=".12"/><text x="80" y="300" fill="white" font-family="system-ui,sans-serif" font-size="58" font-weight="700">${safeTopic}</text><text x="82" y="365" fill="white" opacity=".8" font-family="system-ui,sans-serif" font-size="25">${escapeHtml(project.brand)} · review draft</text></svg>`;
  return { id: randomUUID(), mimeType: "image/svg+xml", encoding: "utf8", filename: `${slugify(topic)}.svg`, alt: topic, prompt, data: svg };
}

function words(html: string) {
  return html.replace(/<[^>]+>/g, " ").trim().split(/\s+/).filter(Boolean);
}

export function scoreEditorial(job: Pick<GenerationJob, "articleHtml" | "faqs" | "seo" | "outline">): EditorialScore {
  const text = words(job.articleHtml);
  const sentences = job.articleHtml.replace(/<[^>]+>/g, " ").split(/[.!?]+/).map((item) => words(item).length).filter(Boolean);
  const unique = new Set(text.map((word) => word.toLowerCase())).size;
  const specificity = Math.min(25, Math.round(text.length / 12));
  const structure = Math.min(20, job.outline.length * 4 + Math.min(job.faqs.length, 4));
  const variety = sentences.length > 1 ? Math.min(20, 8 + Math.round(Math.max(...sentences) - Math.min(...sentences))) : 5;
  const repetition = text.length ? Math.min(20, Math.round((unique / text.length) * 26)) : 0;
  const metadata = Math.min(15, (job.seo.title ? 5 : 0) + (job.seo.description.length >= 50 ? 5 : 0) + (job.seo.slug ? 5 : 0));
  const total = specificity + structure + variety + repetition + metadata;
  return {
    total,
    label: total >= 80 ? "strong" : total >= 60 ? "solid" : "needs-work",
    breakdown: { specificity, structure, sentenceVariety: variety, lexicalVariety: repetition, metadata },
    reasons: [
      `Specificity reflects draft length and usable detail (${specificity}/25).`,
      `Structure reflects distinct sections and FAQs (${structure}/20).`,
      `Naturalness uses sentence and lexical variety, not an AI-authorship percentage (${variety + repetition}/40).`,
      `Metadata checks title, description and slug completeness (${metadata}/15).`,
    ],
  };
}

export function newJob(project: ProjectProfile, topic: string, requestedDate: string, deliveryId?: string): GenerationJob {
  const now = new Date().toISOString();
  return {
    id: randomUUID(), projectId: project.id, topic, deliveryId, outcome: "review_required", currentStage: "outline",
    stages: {
      outline: { status: "pending", revision: 1 }, content: { status: "invalidated", revision: 0 },
      image: { status: "invalidated", revision: 0 }, review: { status: "invalidated", revision: 0 },
    },
    outline: generateOutline(project, topic), articleHtml: "", faqs: [], seo: { title: "", description: "", slug: "" },
    images: [], score: null, telegram: { status: "not-requested" }, createdAt: now, updatedAt: now,
    reviewNonce: randomUUID(),
    publication: { requestedDate, status: "unapproved", active: false },
  };
}

export function invalidateAfter(job: GenerationJob, stage: StageName) {
  if (["scheduled", "published"].includes(job.publication.runStatus || "")) throw new Error("Delivered articles are locked. Create a new draft for revisions.");
  job.reviewNonce = randomUUID();
  const index = STAGES.indexOf(stage);
  for (const downstream of STAGES.slice(index + 1)) job.stages[downstream].status = "invalidated";
  if (index < 1) { job.articleHtml = ""; job.faqs = []; job.seo = { title: "", description: "", slug: "" }; }
  if (index < 2) job.images = [];
  job.score = null;
  if (["approved", "rejected", "date-required"].includes(job.publication.status)) {
    job.publication = { requestedDate: job.publication.requestedDate, requestedTime: job.publication.requestedTime, status: "invalidated", active: false };
  }
  job.outcome = "review_required";
}
