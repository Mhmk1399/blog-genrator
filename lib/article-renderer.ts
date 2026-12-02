import { load } from "cheerio";
import { createPreviewToken } from "./preview-token";
import { sanitizeArticleHtml } from "./article-html";
import type {GenerationJob} from "./types";
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]!));
export function privateImageUrl(jobId:string,imageId:string) {
  if(!process.env.PREVIEW_SIGNING_SECRET)return "";
  return "/api/jobs/"+encodeURIComponent(jobId)+"/images/"+encodeURIComponent(imageId)+"?token="+encodeURIComponent(createPreviewToken(jobId));
}
export function renderArticleHtml(job:GenerationJob,options:{includeFaqs?:boolean;imageUrls?:Record<string,string>;inlineImages?:boolean}={}) {
  const $=load(sanitizeArticleHtml(job.articleHtml),{},false);
  $("h1").remove();
  $("h2,h3,h4,h5,h6").each((index,element)=>{$(element).attr("id","section-"+(index+1));});
  if(options.inlineImages!==false) {
    for(const image of job.images.filter(image=>image.role==="inline" && image.sectionId)){
      const url=options.imageUrls ? options.imageUrls[image.id] : privateImageUrl(job.id,image.id);
      if(!url)continue;
      // Asset URLs come only from the private signed route or the configured destination uploader.
      if(!url.startsWith("/api/jobs/") && !/^https?:\/\//.test(url))continue;
      const heading=$("[id='"+image.sectionId!.replace(/[^a-zA-Z0-9_-]/g,"")+"']").first();
      if(!heading.length)continue;
      const figure='<figure class="article-figure"><img src="'+escape(url)+'" alt="'+escape(image.alt)+'" width="1536" height="1024" loading="lazy" decoding="async"/>'+(image.caption?'<figcaption>'+escape(image.caption)+'</figcaption>':"")+"</figure>";
      let last=heading;let next=heading.next();
      while(next.length && !/^h[2-6]$/.test(next.prop("tagName")?.toLowerCase()||"")){last=next;next=next.next();}
      last.after(figure);
    }
  }
  if(options.includeFaqs!==false && job.faqs.length){
    $.root().append('<section id="faqs"><h2>Frequently asked questions</h2>'+job.faqs.map((faq,index)=>'<div id="faq-'+(index+1)+'"><h3>'+escape(faq.question)+'</h3><p>'+escape(faq.answer)+"</p></div>").join("")+"</section>");
  }
  return $.html();
}
