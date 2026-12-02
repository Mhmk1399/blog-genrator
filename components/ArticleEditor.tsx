"use client";

import { useState, useCallback, useEffect } from "react";
import Image from "next/image";
import { CalendarClock, Check, ChevronDown, Code2, ExternalLink as OpenInNewIcon, Eye, FileJson, Target, LoaderCircle, RotateCcw, Save, Send, ShieldCheck, X } from "lucide-react";
import type { StageName } from "@/lib/types";
import ArticleSeoReport from "./ArticleSeoReport";
import { ExternalLink, Modal, StatusPill } from "./StudioPrimitives";
import { articleState, displayDate, errorMessage, publicationDate, type ArticleEditorial, type StudioApi, type StudioArticle, type StudioProject } from "./studio-types";

const stages: StageName[] = ["outline", "content", "image", "review"];
function escape(value: string) { return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!); }

function imageSource(image: StudioArticle["images"][number] & {src?:string}) {
  if(image.src)return image.src;
  const data=image.encoding==="base64"?image.data:btoa(unescape(encodeURIComponent(image.data)));
  return "data:"+image.mimeType+";base64,"+data;
}

export default function ArticleEditor({ article, project, initialPreviewUrl, api, onClose, onUpdate }: { article: StudioArticle; project?: StudioProject; initialPreviewUrl?: string; api: StudioApi; onClose: () => void; onUpdate: (job: StudioArticle) => void }) {
  const [job, setJob] = useState(article);
  const [tab, setTab] = useState("preview");
  const [html, setHtml] = useState(article.articleHtml);
  const [seo, setSeo] = useState(article.seo);
  const [editorial,setEditorial] = useState<ArticleEditorial>(()=>article.editorial || {primaryKeyword:"",secondaryKeywords:[],pillarIds:[],targetWordCountMin:project?.editorial?.wordCountMin || 1200,targetWordCountMax:project?.editorial?.wordCountMax || 1600,imageCount:project?.editorial?.imageCount || 3});
  const [date, setDate] = useState(article.publication.requestedDate || "");
  const [time, setTime] = useState(article.publication.requestedTime || project?.publicationTime || "09:00");
  const [faqs, setFaqs] = useState(article.faqs);
  const [previewUrl, setPreviewUrl] = useState(initialPreviewUrl || "");
  const [publishNow, setPublishNow] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const state = articleState(job);
  const delivered = ["scheduled", "published", "simulation"].includes(state);
  const isGenerating = job.outcome === "generating";
  const locked = isGenerating || delivered || job.publication.status === "approved" || !!job.publication.externalId;
  const dirty = (job.editorial ? JSON.stringify(editorial)!==JSON.stringify(job.editorial) : !!editorial.primaryKeyword) || html !== job.articleHtml || JSON.stringify(seo) !== JSON.stringify(job.seo) || JSON.stringify(faqs) !== JSON.stringify(job.faqs) || date !== (job.publication.requestedDate || "") || time !== (job.publication.requestedTime || project?.publicationTime || "09:00");
  const update = useCallback((next: StudioArticle) => {
    setJob(next); setHtml(next.articleHtml); setSeo(next.seo); setFaqs(next.faqs);
    if(next.editorial)setEditorial(next.editorial);
    setDate(next.publication.requestedDate || ""); setTime(next.publication.requestedTime || project?.publicationTime || "09:00");
    onUpdate(next);
  }, [onUpdate, project?.publicationTime]);
  useEffect(() => {
    if (busy || dirty || !["generating", "failed"].includes(job.outcome)) return;
    const timer = setInterval(() => {
      void api<{job: StudioArticle; previewUrl?: string}>(`/api/jobs/${job.id}`).then(data => {
        update(data.job);
        if (data.previewUrl) setPreviewUrl(data.previewUrl);
      }).catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [api, busy, dirty, job.id, job.outcome, update]);
  async function save() {
    if (busy || isGenerating) return;
    setBusy("save"); setMessage(""); setIsError(false);
    try {
      const data = await api<{ job: StudioArticle }>(`/api/jobs/${job.id}`, { method: "PATCH", body: JSON.stringify({ articleHtml: html, seo, faqs, editorial: {...editorial,secondaryKeywords:editorial.secondaryKeywords.map(item=>item.trim()).filter(Boolean)}, desiredPublicationDate: date, publicationTime: time }) });
      update(data.job); setMessage("Changes saved. Review this version before approving publication.");
    } catch (error) { setIsError(true); setMessage(errorMessage(error)); }
    finally { setBusy(""); }
  }
  async function decision(action: "approve" | "reject" | "request-review") {
    if (busy || isGenerating) return;
    setBusy(action); setMessage(""); setIsError(false);
    try {
      const data = await api<{ job: StudioArticle; previewUrl?: string; message?: string }>(`/api/jobs/${job.id}/decision`, { method: "POST", body: JSON.stringify({ action, publishNow: action === "approve" && publishNow, desiredPublicationDate: date, publicationTime: time }) });
      update(data.job); if (data.previewUrl) setPreviewUrl(data.previewUrl);
      setMessage(data.message || (action === "request-review" ? "Review sent to Telegram." : action === "reject" ? "Draft rejected. It has not been published." : "Approval saved and article delivered."));
    } catch (error) {
      setIsError(true); setMessage(errorMessage(error));
      try {
        const latest = await api<{ job: StudioArticle; previewUrl?: string }>(`/api/jobs/${job.id}`);
        update(latest.job);
        if (latest.previewUrl) setPreviewUrl(latest.previewUrl);
      } catch { /* Keep the original action error visible if refreshing also fails. */ }
    }
    finally { setBusy(""); }
  }
  async function retryGeneration() {
    if (busy || isGenerating) return;
    setBusy("retry"); setMessage("Resuming generation. Completed stages will be kept."); setIsError(false);
    try {
      const data = await api<{job: StudioArticle; previewUrl?: string}>(`/api/jobs/${job.id}/retry`, {method: "POST"});
      update(data.job); if (data.previewUrl) setPreviewUrl(data.previewUrl);
      setMessage("Article ready for review.");
    } catch (error) {setIsError(true);setMessage(errorMessage(error));}
    finally {setBusy("");}
  }
  async function advance(stage: StageName, action: "approve" | "regenerate") {
    if (busy || isGenerating) return;
    setBusy(stage); setMessage(""); setIsError(false);
    try {
      const data = await api<{ job: StudioArticle }>(`/api/jobs/${job.id}/stage`, { method: "POST", body: JSON.stringify({ stage, action }) });
      update(data.job); setMessage(`${stage[0].toUpperCase() + stage.slice(1)} ${action === "approve" ? "approved" : "regenerated"}.`);
    } catch (error) { setIsError(true); setMessage(errorMessage(error)); }
    finally { setBusy(""); }
  }
  const inlineImages = job.images.filter(image=>image.role==="inline");
  let previewBody = html.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, "");
  let headingIndex = 0;
  previewBody = previewBody.replace(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi, heading=>{
    headingIndex++;
    const illustration = inlineImages.find(image=>image.sectionId==="section-"+headingIndex);
    if(!illustration)return heading;
    const source = imageSource(illustration);
    const figure = '<figure><img alt="'+escape(illustration.alt)+'" src="'+escape(source)+'" loading="lazy"/>'+(illustration.caption?'<figcaption>'+escape(illustration.caption)+'</figcaption>':'')+'</figure>';
    return heading+figure;
  });
  const compiledBody = (job.blog as {content?:{compiledHtml?:string}} | undefined)?.content?.compiledHtml;
  const faqBody = faqs.length ? '<section><h2>Frequently asked questions</h2>'+faqs.map(faq=>'<h3>'+escape(faq.question)+'</h3><p>'+escape(faq.answer)+'</p>').join("")+'</section>' : "";
  const frameBody = !dirty && compiledBody ? compiledBody : previewBody+faqBody;
  const frameHtml = `<!doctype html><html lang="${project?.language === "Persian" ? "fa" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:Georgia,serif;color:#263b36;font-size:17px;line-height:1.85;margin:0;padding:24px 30px 60px}h1{font-size:30px;line-height:1.3;letter-spacing:-.6px}h2{font-size:25px;line-height:1.4;margin-top:32px}h3{font-size:20px}a{color:#235b4e}img{max-width:100%;height:auto;border-radius:8px}figure{margin:30px 0}figure img{display:block;width:100%;aspect-ratio:1.55;object-fit:cover}figcaption{font-size:12px;line-height:1.7;color:#809272;margin-top:10px;font-family:system-ui,sans-serif}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #dfe4de;padding:8px}blockquote{border-left:3px solid #bdd290;padding-left:20px;margin-left:0}section{margin-bottom:20px}pre{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:500px){body{padding:18px;font-size:16px}h1{font-size:25px}}</style></head><body>${frameBody}</body></html>`;
  return <Modal title="Article workspace" eyebrow={project?.name || "Editorial review"} wide onClose={() => {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    onClose();
  }} busy={!!busy}>
    <div className="editor-layout">
      <section className="editor-main">
        <div className="editor-title"><div className="article-meta"><StatusPill state={state}/><span>{displayDate(job.createdAt)} · {project?.language || "English"}</span></div><h3>{job.seo.title || job.topic}</h3>{job.seo.description && <p>{job.seo.description}</p>}</div>
        {isGenerating && <div className="editor-generation-note" role="status"><LoaderCircle className="spin" size={20}/><div><strong>Your article is still taking shape.</strong><p>Writing and images are being completed. Preview and SEO remain available; editing, regeneration and approval unlock when generation finishes.</p></div></div>}
        <div className="editor-tabs" role="tablist" aria-label="Article views">{[{ id: "preview", label: "Preview", icon: Eye }, { id: "edit", label: "Edit article", icon: Code2 }, { id: "seo", label: "SEO & links", icon: Target }, { id: "data", label: "Blog data", icon: FileJson }].map(item => <button key={item.id} type="button" role="tab" id={`editor-tab-${item.id}`} aria-controls={`editor-panel-${item.id}`} aria-selected={tab === item.id} className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}><item.icon size={16}/>{item.label}</button>)}{previewUrl && <a href={previewUrl} target="_blank" rel="noreferrer" className="preview-external" aria-label="Open private preview in new tab"><OpenInNewIcon size={16}/></a>}</div>
        <div className="editor-panel" role="tabpanel" id={`editor-panel-${tab}`} aria-labelledby={`editor-tab-${tab}`}>
          {tab === "preview" && <>{job.images.filter(image=>image.role==="cover" || !image.role).slice(0,1).map(image => <Image className="editor-cover" key={image.id} src={imageSource(image)} alt={image.alt} width={1200} height={630} unoptimized/>)}<iframe className="article-frame" sandbox="" srcDoc={frameHtml} title="Article preview"/></>}
          {tab === "edit" && <div className="edit-fields"><p className="field-help">Saving changes creates a new review version and clears any previous approval.</p><label>SEO title<input className="studio-input" value={seo.title} maxLength={120} disabled={locked || !!busy} onChange={event => setSeo({ ...seo, title: event.target.value })}/></label><label>Meta description<textarea className="studio-input" rows={3} value={seo.description} maxLength={180} disabled={locked || !!busy} onChange={event => setSeo({ ...seo, description: event.target.value })}/></label><label>Article slug<input className="studio-input" value={seo.slug} disabled={locked || !!busy} onChange={event => setSeo({ ...seo, slug: event.target.value })}/></label><label>Article HTML<textarea className="studio-input html-editor" rows={18} value={html} spellCheck={false} disabled={locked || !!busy} onChange={event => setHtml(event.target.value)}/></label><div className="section-heading compact"><h4>Frequently asked questions</h4>{!locked && <button className="text-link" type="button" onClick={() => setFaqs([...faqs, { question: "", answer: "" }])} disabled={!!busy}>Add FAQ</button>}</div>{faqs.map((faq, index) => <div className="faq-edit" key={index}><label>Question {index + 1}<input className="studio-input" value={faq.question} disabled={locked || !!busy} onChange={event => setFaqs(faqs.map((item, position) => position === index ? { ...item, question: event.target.value } : item))}/></label><label>Answer<textarea className="studio-input" rows={2} value={faq.answer} disabled={locked || !!busy} onChange={event => setFaqs(faqs.map((item, position) => position === index ? { ...item, answer: event.target.value } : item))}/></label>{!locked && <button type="button" className="text-link danger-text" disabled={!!busy} onClick={() => setFaqs(faqs.filter((_, position) => position !== index))}>Remove FAQ</button>}</div>)}<button className="studio-button" type="button" onClick={save} disabled={!dirty || locked || !!busy}>{busy === "save" ? <LoaderCircle size={16} className="spin"/> : <Save size={16}/>}Save changes</button></div>}
          {tab === "seo" && <><ArticleSeoReport sitePlan={job.sitePlan} siteSnapshotAt={job.siteSnapshotAt} report={job.keywordReport} brief={editorial} pillars={project?.editorial?.pillars || []} onChange={setEditorial} disabled={locked || !!busy}/><div className="seo-save-row"><button type="button" className="studio-button" onClick={save} disabled={!dirty || locked || !!busy}><Save size={16}/>Save keyword brief</button></div></>}
          {tab === "data" && <div className="data-panel"><p className="field-help">Structured content prepared for the Success Van blog model.</p><pre>{JSON.stringify(job.blog || { content: { topic: job.topic, compiledHtml: job.articleHtml, faqs: job.faqs, headings: job.outline }, seo: job.seo, publication: job.publication }, null, 2)}</pre></div>}
        </div>
      </section>
      <aside className="editor-rail">
        <section className="rail-section"><div className="rail-heading"><ShieldCheck size={18}/><h3>Editorial check</h3></div>{job.score ? <><div className="score-number">{job.score.total}<span>/100</span><span className="score-label">{job.score.label.replaceAll("-", " ")}</span></div><div className="score-meter"><span style={{ width: `${job.score.total}%` }}/></div><p className="field-help">Editorial quality score, not an AI detection score.</p><details className="score-notes"><summary>View editorial notes<ChevronDown size={14}/></summary><ul>{job.score.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></details></> : <p className="field-help">Complete generation to see the editorial check.</p>}</section>
        <section className="rail-section"><div className="rail-heading"><CalendarClock size={18}/><h3>Publish plan</h3></div><p className="field-help">{project?.publicationTimezone || "UTC"} · {project?.publisher.adapter === "mock" ? "Simulation destination" : "Connected project database"}</p>
          {delivered ? <div className="delivery-summary"><Check size={20}/><strong>{state === "published" ? "Published to your project" : state === "simulation" ? "Simulation complete" : "Scheduled on your project"}</strong><p>{publicationDate(job.publication.scheduledFor, project?.publicationTimezone).date} · {publicationDate(job.publication.scheduledFor, project?.publicationTimezone).time}<span className="timezone-label">{project?.publicationTimezone || "UTC"}</span></p>{job.publication.publicUrl && <ExternalLink href={job.publication.publicUrl}>View article</ExternalLink>}</div> : <><label>Publication date<input className="studio-input" type="date" value={date} onChange={event => setDate(event.target.value)} disabled={locked || !!busy || publishNow}/></label><label>Publication time<input className="studio-input" type="time" value={time} onChange={event => setTime(event.target.value)} disabled={locked || !!busy || publishNow}/></label><label className="check-label publish-now"><input type="checkbox" checked={publishNow} onChange={event => setPublishNow(event.target.checked)} disabled={locked || !!busy}/><span>Publish immediately instead</span></label>{dirty && <div className="unsaved-note">Unsaved changes. Save before requesting review or publishing.<button className="text-link" type="button" onClick={save} disabled={locked || !!busy}>Save changes</button></div>}<button type="button" className="studio-button full" onClick={() => decision("approve")} disabled={isGenerating || !!busy || dirty || (job.publication.status !== "approved" && !publishNow && !date) || !project?.publisher.enabled}>{busy === "approve" ? <LoaderCircle className="spin" size={16}/> : <Check size={16}/>} {job.publication.status === "approved" ? "Retry delivery" : publishNow ? "Approve & publish now" : "Approve & schedule"}</button><p className="field-help">{!project?.publisher.enabled ? "Enable publishing in project settings first." : publishNow ? "Approval makes this article public on your project immediately." : "Approval writes this version to the destination and schedules its release."}</p><div className="rail-actions"><button className="studio-button secondary" type="button" onClick={() => decision("request-review")} disabled={locked || !!busy || dirty}>{busy === "request-review" ? <LoaderCircle size={15} className="spin"/> : <Send size={15}/>}Send to Telegram</button><button className="studio-button ghost danger-text" type="button" onClick={() => decision("reject")} disabled={locked || !!busy || dirty}><X size={15}/>Reject</button></div></>}
        </section>
        <section className="rail-section"><details className="stage-details"><summary>Generation stages<ChevronDown size={15}/></summary><div className="stage-list">{stages.map(stage => <div key={stage}><span><strong>{stage}</strong><small>{job.stages[stage].status} · v{job.stages[stage].revision}</small></span><div><button className="icon-button" type="button" aria-label={`Approve ${stage}`} title={`Approve ${stage}`} onClick={() => advance(stage, "approve")} disabled={locked || !!busy || dirty || job.stages[stage].status !== "pending"}><Check size={15}/></button><button className="icon-button" type="button" aria-label={`Regenerate ${stage}`} title={`Regenerate ${stage}`} onClick={() => advance(stage, "regenerate")} disabled={locked || !!busy || dirty}>{busy === stage ? <LoaderCircle className="spin" size={15}/> : <RotateCcw size={15}/>}</button></div></div>)}</div></details><div className="telegram-delivery"><Send size={14}/><span>Telegram: {job.telegram.status.replaceAll("-", " ")}</span></div>{job.telegram.detail && <p className="field-help">{job.telegram.detail}</p>}</section>
        {job.outcome === "failed" && !locked && <button className="studio-button secondary full" type="button" onClick={retryGeneration} disabled={!!busy}>{busy === "retry" ? <LoaderCircle className="spin" size={16}/> : <RotateCcw size={16}/>}Retry generation</button>}
        {(message || job.error) && <p className={`inline-message ${isError || job.error ? "error" : "success"}`} role="status">{message || job.error}</p>}
      </aside>
    </div>
  </Modal>;
}
