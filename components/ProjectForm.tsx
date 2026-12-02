"use client";

import { useState, type FormEvent } from "react";
import { Check, Database, LoaderCircle, PlugZap, Save } from "lucide-react";
import { Modal } from "./StudioPrimitives";
import { errorMessage, type StudioApi, type StudioProject } from "./studio-types";

export default function ProjectForm({ project, api, onClose, onSaved }: { project?: StudioProject; api: StudioApi; onClose: () => void; onSaved: (project: StudioProject) => void }) {
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState("");
  const [testOk, setTestOk] = useState(false);
  const [adapter, setAdapter] = useState(project?.publisher.adapter || "successvan-mongodb");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage("");
    const values = new FormData(event.currentTarget);
    const body = {
      ...Object.fromEntries(values), approvedFacts: String(values.get("approvedFacts") || "").split("\n").map(item => item.trim()).filter(Boolean),
      telegramEnabled: values.has("telegramEnabled"),
      publisher: { adapter, enabled: values.has("publisherEnabled"), destination: String(values.get("databaseName") || project?.publisher.destination || "") },
    };
    try {
      const data = await api<{ project: StudioProject }>(project ? `/api/projects/${project.id}` : "/api/projects", { method: project ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved(data.project);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function testConnection() {
    if (!project || testing) return;
    setTesting(true); setMessage(""); setTestOk(false);
    try {
      const result = await api<{ ok: boolean; databaseName: string; collectionName: string }>(`/api/projects/${project.id}/test`, { method: "POST" });
      setTestOk(true); setMessage(`Connected to ${result.databaseName} · ${result.collectionName}. No article was written.`);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setTesting(false); }
  }
  return <Modal title={project ? project.name : "Connect a project"} eyebrow={project ? "Project settings" : "A new home for your content"} onClose={onClose} busy={busy}>
    <form className="project-form" onSubmit={save}>
      <div className="dialog-body">
        <section className="form-section"><div className="section-heading"><span className="step-number">01</span><div><h3>Project profile</h3><p>Give every article the right context.</p></div></div>
          <div className="form-grid"><label>Project name<input className="studio-input" name="name" defaultValue={project?.name} placeholder="Success Van" required maxLength={120}/></label><label>Brand name<input className="studio-input" name="brand" defaultValue={project?.brand} placeholder="Success Van Hire" required maxLength={120}/></label></div>
          <label>Website address<input className="studio-input" type="url" name="siteUrl" defaultValue={project?.siteUrl} placeholder="https://your-site.com" required/></label>
          <div className="form-grid"><label>Audience<input className="studio-input" name="audience" defaultValue={project?.audience} placeholder="Who are you writing for?"/></label><label>Article language<input className="studio-input" name="language" defaultValue={project?.language || "English"}/></label></div>
          <label>Approved brand facts<textarea className="studio-input" name="approvedFacts" rows={3} defaultValue={project?.approvedFacts.join("\n")} placeholder="One verified fact per line"/><span className="field-help">Facts the AI can use. Leave unknown claims out.</span></label>
        </section>
        <section className="form-section"><div className="section-heading"><span className="step-number">02</span><div><h3>Publishing destination</h3><p>Connect the database that powers this website.</p></div></div>
          <label>Blog format<select className="studio-input" name="adapter" value={adapter} onChange={event => setAdapter(event.target.value)}><option value="successvan-mongodb">Structured blog · MongoDB</option><option value="mock">Simulation · no live publishing</option></select></label>
          {adapter === "successvan-mongodb" && <><div className="connection-note"><Database size={18}/><span>Compatible with Cheetah Nova and Success Van blog content, FAQs, SEO and media.</span></div>
            <label>MongoDB connection address<input className="studio-input" name="databaseUri" type="password" autoComplete="off" placeholder={project?.connectionConfigured ? "Connection saved — leave blank to keep" : "mongodb+srv://…"}/><span className="field-help">Stored encrypted. Your saved connection is never shown here.</span></label>
            <details className="advanced-settings"><summary>Use an environment variable instead</summary><label>Connection variable name<input className="studio-input" name="uriEnv" defaultValue={project?.connection?.uriEnv} placeholder="SUCCESS_VAN_MONGODB_URI" autoComplete="off"/></label></details>
            <div className="form-grid"><label>Database name<input className="studio-input" name="databaseName" defaultValue={project?.connection?.databaseName || ""} placeholder="Use database from address"/></label><label>Collection<input className="studio-input" name="collectionName" defaultValue={project?.connection?.collectionName || "blogs"}/></label></div>
            <label>Image storage<select className="studio-input" name="mediaStorage" defaultValue={project?.connection?.mediaStorage || "s3"}><option value="s3">Amazon S3</option><option value="mongodb">Project database · private until published</option></select></label>
            <label>S3 configuration prefix<input className="studio-input" name="storageEnvPrefix" defaultValue={project?.connection?.storageEnvPrefix} placeholder="SUCCESS_VAN"/><span className="field-help">Environment prefix for this project’s S3 image storage.</span></label>
          </>}
          <label className="check-label"><input type="checkbox" name="publisherEnabled" defaultChecked={project?.publisher.enabled}/><span><strong>Enable publishing to this project</strong><small>Every article still needs your approval before delivery.</small></span></label>
          {project && <button className="studio-button secondary" type="button" onClick={testConnection} disabled={testing || busy}>{testing ? <LoaderCircle className="spin" size={16}/> : <PlugZap size={16}/>}Test saved connection</button>}
        </section>
        <section className="form-section"><div className="section-heading"><span className="step-number">03</span><div><h3>Writing & delivery</h3><p>Defaults you can refine for each draft.</p></div></div>
          <label>Shared instructions<textarea className="studio-input" name="systemPrompt" rows={3} maxLength={4000} defaultValue={project?.systemPrompt} placeholder="Brand principles, constraints and words to avoid…"/></label>
          <label>Writing style<textarea className="studio-input" name="articlePrompt" rows={3} maxLength={4000} defaultValue={project?.articlePrompt} placeholder="Tone, article length and editorial guidance…"/></label>
          <label>Image style<textarea className="studio-input" name="imageStyle" rows={2} maxLength={1500} defaultValue={project?.imageStyle || "Clean editorial photography, natural lighting, no text or logos"}/></label>
          <p className="field-help">Prompt variables: {"{{topic}}, {{brand}}, {{audience}}, {{language}}, {{siteUrl}}"}.</p>
          <div className="form-grid"><label>Publication timezone<input className="studio-input" name="publicationTimezone" defaultValue={project?.publicationTimezone || "Europe/London"} placeholder="Europe/London" required/></label><label>Default publication time<input className="studio-input" type="time" name="publicationTime" defaultValue={project?.publicationTime || "09:00"} required/></label></div>
          <label className="check-label"><input type="checkbox" name="telegramEnabled" defaultChecked={project?.telegramEnabled}/><span><strong>Send drafts to Telegram</strong><small>Get a private preview and approve or reject from your chat.</small></span></label>
        </section>
        {message && <p className={`inline-message ${testOk ? "success" : "error"}`} role="status">{testOk && <Check size={16}/>} {message}</p>}
      </div>
      <footer className="dialog-footer"><button type="button" className="studio-button secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="studio-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16}/> : <Save size={16}/>} {busy ? "Saving…" : project ? "Save project" : "Create project"}</button></footer>
    </form>
  </Modal>;
}
