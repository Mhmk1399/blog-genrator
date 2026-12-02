import { renderArticleHtml } from "./article-renderer";
import { load } from "cheerio";
import { sanitizeArticleHtml } from "./article-html";
import { slugify } from "./engine";
import type { BlogDocument, GenerationJob, ProjectProfile } from "./types";
export function buildBlogDocument(project: ProjectProfile, job: GenerationJob, imageUrls?: Record<string,string>): BlogDocument {
  const html = sanitizeArticleHtml(job.articleHtml);
  const $ = load(html, {}, false);
  $("h1").remove();
  const headings: BlogDocument["content"]["headings"] = [];
  $("h2,h3,h4,h5,h6").each((index, element) => {
    const heading = $(element);
    heading.attr("id", `section-${index + 1}`);
    const body: string[] = [];
    let next = heading.next();
    while (next.length && !/^h[2-6]$/.test(next.prop("tagName")?.toLowerCase() || "")) {
      body.push($.html(next)); next = next.next();
    }
    headings.push({id: `section-${index + 1}`, level: Number(element.tagName.slice(1)), text: heading.text().trim(), content: sanitizeArticleHtml(body.join("\n")), type: "normal", generateImage: false});
  });
  const firstHeading = $("h2,h3,h4,h5,h6").first();
  const summary = firstHeading.length ? firstHeading.parent().is("section") ? firstHeading.parent().prevAll().toArray().reverse().map(element => $.html(element)).join("") : firstHeading.prevAll().toArray().reverse().map(element => $.html(element)).join("") : $.html();
  const faqs = job.faqs.map((faq,index) => ({id: `faq-${index + 1}`, ...faq}));
  const compiledHtml = renderArticleHtml(job, {imageUrls});
  const wordCount = load(compiledHtml).text().trim().split(/\s+/).filter(Boolean).length;
  const slug = slugify(job.seo.slug || job.topic);
  return {
    content: {topic: job.topic, summary: sanitizeArticleHtml(summary), headings, conclusion: "", faqs, tableOfContents: true, compiledHtml},
    seo: {seoTitle: job.seo.title || job.topic, seoDescription: job.seo.description, focusKeyword: job.editorial?.primaryKeyword || job.topic, canonicalUrl: new URL(`/blog/${slug}`, project.siteUrl).toString(), tags: job.editorial?.secondaryKeywords || [], author: project.brand, publishDate: null, anchors: (project.editorial?.pillars || []).filter(page => job.editorial?.pillarIds.includes(page.id)).map(page => ({id:page.id,keyword:page.anchorText,url:page.url}))},
    media: {featuredImage: "", mediaLibrary: []},
    generationProgress: {currentStep: "completed", headingsApproved: true, imagesApproved: true, contentApproved: headings.map(() => true), summaryApproved: true, conclusionApproved: true, faqApproved: true, seoApproved: true},
    slug, status: "draft", scheduledPublishDate: null, views: 0, readingTime: Math.max(1, Math.ceil(wordCount / 200)), wordCount, seoScore: job.score?.total || 0,
  };
}
