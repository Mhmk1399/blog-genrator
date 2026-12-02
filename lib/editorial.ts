import { randomUUID } from "node:crypto";
import { load } from "cheerio";
import type {ArticleBrief, EditorialSettings, GenerationJob, KeywordCluster, KeywordReport, ProjectProfile} from "./types";
export function defaultEditorial(): EditorialSettings {return {wordCountMin:1000,wordCountMax:1500,imageCount:3,keywords:[],pillars:[]};}
const text = (value:unknown,max=200) => {if(typeof value!=="string"||value.trim().length>max)throw new Error("Use text of at most "+max+" characters");return value.trim();};
const strings = (value:unknown,max=20) => {if(!Array.isArray(value)||value.length>max)throw new Error("Provide up to "+max+" items");return [...new Set(value.map(item=>text(item,500)).filter(Boolean))];};
export function configureEditorial(value: unknown, project: ProjectProfile): EditorialSettings {
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Provide editorial settings");
  const input=value as Partial<EditorialSettings>, result={...defaultEditorial(),...project.editorial};
  if(input.wordCountMin!==undefined)result.wordCountMin=Number(input.wordCountMin);
  if(input.wordCountMax!==undefined)result.wordCountMax=Number(input.wordCountMax);
  if(!Number.isInteger(result.wordCountMin)||result.wordCountMin<400||result.wordCountMin>3000||!Number.isInteger(result.wordCountMax)||result.wordCountMax<result.wordCountMin||result.wordCountMax>4000)throw new Error("Choose an article length between 400 and 4000 words");
  if(input.imageCount!==undefined){if(![1,2,3,4].includes(input.imageCount))throw new Error("Choose between one and four images");result.imageCount=input.imageCount;}
  if(input.pillars!==undefined) {
    if(!Array.isArray(input.pillars)||input.pillars.length>20)throw new Error("Provide up to 20 pillar pages");
    result.pillars=input.pillars.map(page=>{
      const url=new URL(text(page.url,2000),project.siteUrl),origin=new URL(project.siteUrl);
      if(!["https:","http:"].includes(url.protocol)||url.origin!==origin.origin||url.username||url.password||url.hash||url.search)throw new Error("Pillar pages must be canonical URLs on this project's own website");
      const title=text(page.title),anchorText=text(page.anchorText||page.title);
      if(!title||!anchorText)throw new Error("Each pillar page needs a title and descriptive anchor text");
      return {id:page.id?text(page.id,100):randomUUID(),title,url:url.toString(),anchorText,keywords:strings(page.keywords||[])};
    });
    if(new Set(result.pillars.map(page=>page.id)).size!==result.pillars.length)throw new Error("Pillar page IDs must be unique");
  }
  if(input.keywords!==undefined) {
    if(!Array.isArray(input.keywords)||input.keywords.length>30)throw new Error("Provide up to 30 keyword clusters");
    result.keywords=input.keywords.map(cluster=>{
      const primary=text(cluster.primary,150);if(!primary)throw new Error("Each cluster needs a primary keyword");
      if(!["informational","commercial","comparison","transactional"].includes(cluster.intent))throw new Error("Choose a valid search intent");
      const pillarIds=strings(cluster.pillarIds||[]);
      if(pillarIds.some(id=>!result.pillars.some(page=>page.id===id)))throw new Error("Select registered pillar pages for each cluster");
      return {id:cluster.id?text(cluster.id,100):randomUUID(),primary,secondary:strings(cluster.secondary||[]),intent:cluster.intent,pillarIds,topics:strings(cluster.topics||[],50),...(cluster.origin==="site"?{origin:"site" as const}:{})};
    });
    if(new Set(result.keywords.map(cluster=>cluster.id)).size!==result.keywords.length)throw new Error("Keyword cluster IDs must be unique");
  }
  if(result.keywords.some(cluster => cluster.pillarIds.some(id => !result.pillars.some(page => page.id === id)))) throw new Error("Update keyword cluster links before removing a registered pillar page");
  return result;
}
export function clusterForTopic(project:ProjectProfile,topic:string) {
  const tokens=(value:string)=>value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  const topicTokens=new Set(tokens(topic));
  return (project.editorial?.keywords||[]).map(cluster=>({cluster,score:tokens([cluster.primary,...cluster.secondary,...cluster.topics.filter(value=>value.toLowerCase()===topic.toLowerCase())].join(" ")).filter(token=>topicTokens.has(token)).length}))
    .sort((a,b)=>b.score-a.score)[0]?.cluster;
}
export function articleBrief(project: ProjectProfile, topic: string, input: Partial<ArticleBrief> = {}): ArticleBrief {
  const settings={...defaultEditorial(),...project.editorial},cluster=clusterForTopic(project,topic);
  const primaryKeyword=text(input.primaryKeyword!==undefined?input.primaryKeyword:cluster?.primary||topic,200);
  const secondaryKeywords=strings(input.secondaryKeywords!==undefined?input.secondaryKeywords:cluster?.secondary||[]);
  const pillarIds=strings(input.pillarIds!==undefined?input.pillarIds:cluster?.pillarIds||[]);
  if(pillarIds.some(id=>!settings.pillars.some(page=>page.id===id)))throw new Error("Choose pillar pages registered for this project");
  const imageCount=input.imageCount===undefined?settings.imageCount:Number(input.imageCount);
  if(![1,2,3,4].includes(imageCount))throw new Error("Choose between one and four images");
  return {primaryKeyword,secondaryKeywords,pillarIds,targetWordCountMin:settings.wordCountMin,targetWordCountMax:settings.wordCountMax,imageCount};
}
export function editorialPrompt(project:ProjectProfile,brief:ArticleBrief) {
  const pillars=(project.editorial?.pillars||[]).filter(page=>brief.pillarIds.includes(page.id));
  return ["EDITORIAL BRIEF","Primary keyword: "+brief.primaryKeyword,"Supporting terms: "+brief.secondaryKeywords.join("; "),"Target article length: "+brief.targetWordCountMin+"–"+brief.targetWordCountMax+" words.",
    "Use the primary concept naturally in the SEO title, opening and a useful heading where appropriate; vary phrasing. Do not force keyword repetitions to reach a percentage. Write a direct answer, substantive explanations, concrete labelled examples, comparison/checklist where useful, a short conclusion, and useful FAQs. Use descriptive H2 sections; no decorative or stock boilerplate. Do not add images or image URLs; our image pipeline adds them.",
    "Link relevant explanations contextually to these registered pillar pages using descriptive anchor text, at most once per page; do not make a link dump or unrelated CTA:",
    pillars.map(page=>page.title+" | "+page.url+" | suggested anchor: "+page.anchorText).join("\n")||"No pillar links selected."].join("\n");
}
function normalize(value:string){return value.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");}
function occurrences(textValue:string,phrase:string){
  const words=normalize(textValue).split(" ").filter(Boolean),needle=normalize(phrase).split(" ").filter(Boolean);
  if(!needle.length)return 0;let count=0;
  for(let index=0;index<=words.length-needle.length;index++)if(needle.every((word,offset)=>word===words[index+offset])){count++;index+=needle.length-1;}
  return count;
}
export function keywordReport(project:ProjectProfile,job:GenerationJob): KeywordReport {
  const $=load(job.articleHtml);$("script,style,h1").remove();
  const body=$("*").contents().filter((_,node)=>node.type==="text").toArray().map(node=>"data" in node ? node.data : "").join(" "),wordCount=body.match(/[\p{L}\p{N}]+/gu)?.length||0;
  const brief=job.editorial||articleBrief(project,job.topic),keyword=brief.primaryKeyword,count=occurrences(body,keyword);
  const stat=(value:string)=>({keyword:value,count:occurrences(body,value),density:wordCount?Math.round(occurrences(body,value)/wordCount*10000)/100:0});
  const internalLinks:KeywordReport["internalLinks"]=[];
  $("a[href]").each((_,element)=>{try {const url=new URL($(element).attr("href")!,project.siteUrl);if(url.origin===new URL(project.siteUrl).origin)internalLinks.push({url:url.toString(),anchor:$(element).text(),pillarId:project.editorial?.pillars.find(page=>page.url===url.toString())?.id});}catch{}});
  const missingPillars=brief.pillarIds.filter(id=>!internalLinks.some(link=>link.pillarId===id));
  const warnings:string[]=[];
  if(wordCount<brief.targetWordCountMin)warnings.push("Article is shorter than the "+brief.targetWordCountMin+"-word editorial brief.");
  if(wordCount>brief.targetWordCountMax)warnings.push("Article exceeds the "+brief.targetWordCountMax+"-word editorial brief.");
  if(!count)warnings.push("Primary phrase is absent from the article. Check relevance and natural phrasing.");
  const density=wordCount?Math.round(count/wordCount*10000)/100:0;
  if(density>2)warnings.push("Repeated exact phrase may read unnaturally; review for keyword stuffing.");
  if(!occurrences(job.seo.title,keyword))warnings.push("Check whether the primary phrase or a natural variant belongs in the title.");
  if(missingPillars.length)warnings.push(missingPillars.length+" selected pillar page(s) have no contextual internal link.");
  return {wordCount,primary:{keyword,count,density,inTitle:!!occurrences(job.seo.title,keyword),inIntroduction:!!occurrences(body.split(/\s+/).slice(0,120).join(" "),keyword),inHeadings:!!occurrences($("h1,h2,h3").text(),keyword)},secondary:brief.secondaryKeywords.map(stat),internalLinks,missingPillars,warnings};
}
export function localStrategy(project:ProjectProfile): EditorialSettings {
  const existing={...defaultEditorial(),...project.editorial};
  if(existing.keywords.length)return existing;
  // Only derive suggestions from registered pages; never invent a site's routes.
  const pillars=existing.pillars;
  const keywords:KeywordCluster[]=pillars.map(page=>({id:randomUUID(),primary:page.keywords[0]||page.title.toLowerCase(),secondary:page.keywords.slice(1),intent:"informational",pillarIds:[page.id],topics:["How to choose "+page.title.toLowerCase()+" for your business","What to check before investing in "+page.title.toLowerCase(),"Common questions about "+page.title.toLowerCase()]}));
  return {...existing,pillars,keywords};
}
