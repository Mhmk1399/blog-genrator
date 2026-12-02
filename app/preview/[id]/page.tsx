import {notFound} from "next/navigation";
import {connection} from "next/server";
import Image from "next/image";
import {verifyPreviewToken} from "@/lib/preview-token";
import {readStore} from "@/lib/store";
import {buildBlogDocument} from "@/lib/blog-document";
import {renderArticleHtml} from "@/lib/article-renderer";
export const instant=false;
export const metadata={title:"Private article review · Draft Studio",robots:{index:false,follow:false}};
export default async function PreviewPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{token?:string}>}){
 await connection();
 const {id}=await params;const {token=""}=await searchParams;
 if(!token||!verifyPreviewToken(id,token))notFound();
 const data=await readStore();const job=data.jobs.find(item=>item.id===id);const project=data.projects.find(item=>item.id===job?.projectId);
 if(!job||!project)notFound();
 const blog=buildBlogDocument(project,job),image=job.images.find(item=>item.role==="cover")||job.images[0];
 const toc=blog.content.headings.filter(heading=>heading.level===2).slice(0,12);
 const scheduled=job.publication.scheduledFor?new Intl.DateTimeFormat("en-GB",{timeZone:project.publicationTimezone,dateStyle:"medium",timeStyle:"short"}).format(new Date(job.publication.scheduledFor)):job.publication.requestedDate?job.publication.requestedDate+" · "+(job.publication.requestedTime||project.publicationTime):"Publication date to be chosen";
 const body=renderArticleHtml(job,{includeFaqs:true});
 return <main className="private-reading-page">
  <div className="private-reading-topbar"><strong className="private-reading-brand">draftstudio<span aria-hidden="true">.</span></strong><span>{job.publication.runStatus==="published"?"Published copy":job.publication.runStatus==="scheduled"?"Scheduled copy · private preview":"Private preview · awaiting your review"}</span></div>
  <article>
   <header className="reading-header"><p className="eyebrow">{project.brand} / FIELD NOTES</p><h1>{job.seo.title||job.topic}</h1><p>{job.seo.description}</p><div className="reading-byline"><span>By {project.brand}</span><span>{blog.readingTime} min read</span><span>{scheduled}</span><span>{project.publicationTimezone}</span></div></header>
   {image&&<figure className="reading-cover"><Image src={"/api/jobs/"+job.id+"/images/"+image.id+"?token="+encodeURIComponent(token)} alt={image.alt} width={1536} height={1024} sizes="(max-width: 800px) 100vw, 1100px" unoptimized/>{image.caption&&<figcaption>{image.caption}</figcaption>}</figure>}
   <div className="reading-content-grid">
    {toc.length>2?<nav className="reading-toc" aria-label="In this article"><p>IN THIS ARTICLE</p><ol>{toc.map(heading=><li key={heading.id}><a href={"#"+heading.id}>{heading.text}</a></li>)}{job.faqs.length>0&&<li><a href="#faqs">Questions, answered</a></li>}</ol></nav>:<div/>}
    <div className="reading-content"><div className="article-body" dir={/persian|farsi|arabic|فارسی/i.test(project.language)?"rtl":"auto"} dangerouslySetInnerHTML={{__html:body}}/><footer className="reading-review-note"><strong>Your review, before it goes live.</strong><p>Approve or reject this version using the Telegram message or your dashboard. Opening a preview never approves or publishes an article.</p></footer></div>
   </div>
  </article>
 </main>;
}
