"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, ImagePlus, LoaderCircle, ShieldCheck, Sparkles } from "lucide-react";
import { Modal } from "./StudioPrimitives";
import { errorMessage, type Integrations, type StudioApi, type StudioArticle, type StudioProject } from "./studio-types";

export default function ArticleComposer({ projects, initialProject, integrations, api, onClose, onCreated }: { projects: StudioProject[]; initialProject?: string; integrations: Integrations; api: StudioApi; onClose: () => void; onCreated: (job: StudioArticle, previewUrl?: string) => void }) {
  const [projectId, setProjectId] = useState(initialProject || projects[0]?.id || "");
  const [useOpenAI, setUseOpenAI] = useState(integrations.openai.configured && integrations.openai.provider === "openai");
  const [preferAutomaticTopic,setPreferAutomaticTopic]=useState(true);
  const [clusterId, setClusterId] = useState("");
  const [chosenImages,setChosenImages] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const project = projects.find(item => item.id === projectId);
  const canChooseAutomaticTopic=!!project?.siteIntelligence?.enabled&&useOpenAI&&integrations.openai.configured;
  const automaticTopic=canChooseAutomaticTopic&&preferAutomaticTopic;
  const cluster = project?.editorial?.keywords.find(item=>item.id===clusterId) || project?.editorial?.keywords[0];
  const imageCount = chosenImages ?? project?.editorial?.imageCount ?? 3;
  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    const values = new FormData(event.currentTarget);
    try {
      const data = await api<{ job: StudioArticle; previewUrl?: string }>("/api/jobs", { method: "POST", body: JSON.stringify({
        projectId, automaticTopic, ...(automaticTopic?{}:{topic:values.get("topic"),primaryKeyword:cluster?.primary,secondaryKeywords:cluster?.secondary,pillarIds:cluster?.pillarIds}), imagePrompt: values.get("imagePrompt"),
        desiredPublicationDate: values.get("desiredPublicationDate") || "", publicationTime: values.get("publicationTime") || project?.publicationTime,
        useOpenAI, generateDraft: true, imageCount,
      }) });
      onCreated(data.job, data.previewUrl);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <Modal title="What’s the next story?" eyebrow="Create an article" onClose={onClose} busy={busy}>
    <form onSubmit={generate}>
      <div className="dialog-body composer-body">
        <p className="form-intro">Choose your next story, or let AI find a useful topic for this project. Its voice, facts and image style are part of the brief.</p>
        <label>Write for<select className="studio-input" value={projectId} onChange={event => {setProjectId(event.target.value);setClusterId("");setChosenImages(null);setPreferAutomaticTopic(true);}} disabled={busy} required>{projects.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        {canChooseAutomaticTopic&&<fieldset className="pillar-checkboxes" disabled={busy}><legend>Choose the next topic</legend><label className="check-label"><input type="radio" name="topicChoice" checked={automaticTopic} onChange={()=>setPreferAutomaticTopic(true)}/><span><strong>Let AI find the next topic</strong><small>Research this site and choose a fresh service-led angle.</small></span></label><label className="check-label"><input type="radio" name="topicChoice" checked={!automaticTopic} onChange={()=>setPreferAutomaticTopic(false)}/><span><strong>I have a topic</strong><small>Write from your idea and selected keyword brief.</small></span></label></fieldset>}
        {automaticTopic?<div className="composer-strategy"><strong>A topic that belongs to this project.</strong><p className="field-help">AI researches your website, checks published, scheduled and draft articles, and considers services and pillar pages before selecting a distinct topic. Keywords, angle and internal links are planned together. Research and generation use billed OpenAI API credits.</p></div>:<><label>Article topic<textarea className="studio-input topic-input" name="topic" rows={4} maxLength={500} placeholder="For example, a practical guide to choosing the right van for moving day" disabled={busy} required autoFocus/></label>
        {project?.editorial?.keywords.length ? <div className="composer-strategy"><label>Keyword cluster<select className="studio-input" value={cluster?.id || ""} onChange={event=>setClusterId(event.target.value)} disabled={busy}>{project.editorial.keywords.map(item=><option key={item.id} value={item.id}>{item.primary}</option>)}</select></label>{cluster && <><div className="keyword-chips">{cluster.secondary.filter(Boolean).map(keyword=><span key={keyword}>{keyword}</span>)}</div><p className="field-help">Supports {cluster.pillarIds.map(id=>project.editorial?.pillars.find(item=>item.id===id)?.title).filter(Boolean).join(" · ") || "your selected topic"}. Natural use, not a repetition quota.</p></>}</div> : null}
        </>}
        <label>Article imagery<select className="studio-input" value={imageCount} onChange={event=>setChosenImages(Number(event.target.value))} disabled={busy}>{[1,2,3,4].map(count=><option key={count} value={count}>{count===1?"One editorial cover":"Cover + "+(count-1)+" inline "+(count===2?"image":"images")}</option>)}</select><span className="field-help">A dedicated cover and relevant illustrations placed within the article. Each AI image uses API credits.</span></label>
        <label><span className="label-with-icon"><ImagePlus size={16}/>Image direction <span className="optional">Optional</span></span><textarea className="studio-input" name="imagePrompt" rows={2} maxLength={1500} placeholder="A scene, subject or visual detail to include…" disabled={busy}/></label>
        <div className="schedule-box"><div className="section-heading compact"><div><h3>Plan a publication date</h3><p>Optional now. You can set this when you approve.</p></div></div><div className="form-grid"><label>Desired date<input className="studio-input" type="date" name="desiredPublicationDate" disabled={busy}/></label><label>Time<input className="studio-input" type="time" name="publicationTime" defaultValue={project?.publicationTime || "09:00"} key={projectId} disabled={busy}/></label></div><p className="field-help">Project timezone: {project?.publicationTimezone || "UTC"}</p></div>
        <label className="check-label provider-option"><input type="checkbox" checked={useOpenAI} onChange={event => {setUseOpenAI(event.target.checked);setPreferAutomaticTopic(true);}} disabled={busy || !integrations.openai.configured}/><span><strong>Generate with OpenAI</strong><small>{integrations.openai.configured ? "Uses your configured text and image models. API usage is billed by OpenAI." : "Add your OpenAI key to enable AI generation. Local preview generation is available."}</small></span><Sparkles size={18}/></label>
        <div className="composer-promise"><ShieldCheck size={18}/><span>Saved as a private draft. Nothing goes live until you approve.</span></div>
        {busy && <div className="generation-status" role="status"><LoaderCircle className="spin" size={22}/><div><strong>Bringing your article to life</strong><p>{automaticTopic?"Researching the website, checking existing articles, then writing the story and creating its cover and inline images. Keep this window open.":"Preparing the outline, writing the story and creating its cover and inline images. Keep this window open."}</p></div></div>}
        {error && <p className="inline-message error" role="alert">{error}</p>}
      </div>
      <footer className="dialog-footer"><button className="studio-button secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="studio-button" type="submit" disabled={busy || !projectId}>{busy ? <LoaderCircle className="spin" size={17}/> : <Sparkles size={17}/>} {busy ? "Generating…" : "Generate article"}{!busy && <ArrowRight size={17}/>}</button></footer>
    </form>
  </Modal>;
}
