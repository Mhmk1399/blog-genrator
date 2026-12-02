"use client";

import { useState, type FormEvent } from "react";
import { Check, Database, LoaderCircle, PlugZap, Save } from "lucide-react";
import { Modal } from "./StudioPrimitives";
import { errorMessage, type StudioApi, type StudioProject } from "./studio-types";

export default function ProjectForm({ project, api, onClose, onSaved }: { project?: StudioProject; api: StudioApi; onClose: () => void; onSaved: (project: StudioProject) => void }) {
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingStorage,setTestingStorage]=useState(false);
  const [mediaStorage,setMediaStorage]=useState(project?.connection?.mediaStorage||"s3");
  const [storageMode,setStorageMode]=useState(project?.storage?.mode||"proxy");
  const [storageEndpoint,setStorageEndpoint]=useState(project?.storage?.endpoint||"");
  const [message, setMessage] = useState("");
  const [testOk, setTestOk] = useState(false);
  const [adapter, setAdapter] = useState(project?.publisher.adapter || "successvan-mongodb");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || testing || testingStorage) return;
    setBusy(true); setMessage(""); setTestOk(false);
    const values = new FormData(event.currentTarget);
    const body = {
      ...Object.fromEntries([...values].filter(([key])=>!key.startsWith("storage"))),
      localResearchAllowed:values.has("localResearchAllowed"),
      ...(adapter==="successvan-mongodb"?{mediaStorage,...(mediaStorage==="s3"?{storage:{endpoint:storageEndpoint.trim(),bucket:String(values.get("storageBucket")||"").trim(),region:String(values.get("storageRegion")||"us-east-1").trim(),accessKeyId:String(values.get("storageAccessKeyId")||""),secretAccessKey:String(values.get("storageSecretAccessKey")||""),keyPrefix:String(values.get("storageKeyPrefix")||"").trim(),forcePathStyle:values.has("storageForcePathStyle"),mode:storageMode,publicBase:String(values.get("storagePublicBase")||"").trim()}}:{})}:{}),
      approvedFacts: String(values.get("approvedFacts") || "").split("\n").map(item => item.trim()).filter(Boolean),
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
    if (!project || testing || testingStorage || busy) return;
    setTesting(true); setMessage(""); setTestOk(false);
    try {
      const result = await api<{ ok: boolean; databaseName: string; collectionName: string }>(`/api/projects/${project.id}/test`, { method: "POST" });
      setTestOk(true); setMessage(`Connected to ${result.databaseName} · ${result.collectionName}. No article was written.`);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setTesting(false); }
  }
  async function testStorage(){
    if(!project||testing||testingStorage||busy)return;
    setTestingStorage(true);setMessage("");setTestOk(false);
    try{const result=await api<{ok:true;bucket:string;endpoint:string;region:string}>("/api/projects/"+project.id+"/storage/test",{method:"POST",body:"{}"});setTestOk(true);setMessage("Connected to bucket "+result.bucket+" · "+result.region+". No object was written.");}
    catch(error){setMessage(errorMessage(error));}finally{setTestingStorage(false);}
  }
  const working=busy||testing||testingStorage;
  return <Modal title={project ? project.name : "Connect a project"} eyebrow={project ? "Project settings" : "A new home for your content"} onClose={onClose} busy={working}>
    <form className="project-form" onSubmit={save}>
      <fieldset disabled={working} className="dialog-body" style={{border:0,minWidth:0,margin:0}}>
        <section className="form-section"><div className="section-heading"><span className="step-number">01</span><div><h3>Project profile</h3><p>Give every article the right context.</p></div></div>
          <div className="form-grid"><label>Project name<input className="studio-input" name="name" defaultValue={project?.name} placeholder="My project" required maxLength={120}/></label><label>Brand name<input className="studio-input" name="brand" defaultValue={project?.brand} placeholder="Your brand" required maxLength={120}/></label></div>
          <label>Website address<input className="studio-input" type="url" name="siteUrl" defaultValue={project?.siteUrl} placeholder="https://your-site.com" required/></label>
          <label className="check-label"><input type="checkbox" name="localResearchAllowed" defaultChecked={project?.connection?.localResearchAllowed}/><span><strong>Allow research of this local website</strong><small>Only works with the local desktop launcher. Enable this if your website runs on this computer.</small></span></label>
          <div className="form-grid"><label>Audience<input className="studio-input" name="audience" defaultValue={project?.audience} placeholder="Who are you writing for?"/></label><label>Article language<input className="studio-input" name="language" defaultValue={project?.language || "English"}/></label></div>
          <label>Approved brand facts<textarea className="studio-input" name="approvedFacts" rows={3} defaultValue={project?.approvedFacts.join("\n")} placeholder="One verified fact per line"/><span className="field-help">Facts the AI can use. Leave unknown claims out.</span></label>
        </section>
        <section className="form-section"><div className="section-heading"><span className="step-number">02</span><div><h3>Publishing destination</h3><p>Connect the database that powers this website.</p></div></div>
          <label>Blog format<select className="studio-input" name="adapter" value={adapter} onChange={event => setAdapter(event.target.value)}><option value="successvan-mongodb">Structured blog · MongoDB</option><option value="mock">Simulation · no live publishing</option></select></label>
          {adapter === "successvan-mongodb" && <><div className="connection-note"><Database size={18}/><span>Structured article content, FAQs, SEO and media. Connection details are stored encrypted in the dashboard database.</span></div>
            <label>MongoDB connection address<input className="studio-input" name="databaseUri" type="password" autoComplete="off" required={!project?.connectionConfigured} placeholder={project?.connectionConfigured ? "Connection saved — leave blank to keep" : "mongodb+srv://…"}/><span className="field-help">Stored encrypted. Your saved connection is never shown here.</span></label>
            <div className="form-grid"><label>Database name<input className="studio-input" name="databaseName" defaultValue={project?.connection?.databaseName || ""} placeholder="Use database from address"/></label><label>Collection<input className="studio-input" name="collectionName" defaultValue={project?.connection?.collectionName || "blogs"}/></label></div>
            <label>Image storage<select className="studio-input" name="mediaStorage" value={mediaStorage} onChange={event=>setMediaStorage(event.target.value as "s3"|"mongodb")}><option value="s3">S3-compatible object storage</option><option value="mongodb">Project database · private until published</option></select></label>
            {mediaStorage==="s3"&&<>
              <div className="connection-note"><Database size={18}/><span>Enter this project’s bucket settings here. Credentials are encrypted in the dashboard database and never shown again.</span></div>
              <label>Endpoint URL <span className="optional">Optional for AWS</span><input className="studio-input" name="storageEndpoint" type="url" value={storageEndpoint} onChange={event=>setStorageEndpoint(event.target.value)} placeholder="Your storage provider’s endpoint"/><span className="field-help">Use the S3-compatible endpoint from your provider. Leave blank for Amazon S3.</span></label>
              <div className="form-grid"><label>Bucket<input className="studio-input" name="storageBucket" defaultValue={project?.storage?.bucket||""} required placeholder="Your bucket name"/></label><label>Region<input className="studio-input" name="storageRegion" defaultValue={project?.storage?.region||"us-east-1"} required/></label></div>
              <label>Access key ID<input className="studio-input" name="storageAccessKeyId" type="password" autoComplete="off" required={!project?.storage?.accessKeyConfigured} placeholder={project?.storage?.accessKeyConfigured?"Access key saved — leave blank to keep":"Enter access key ID"}/><span className="field-help">{project?.storage?.accessKeyConfigured?"Saved securely. Enter a value only to replace it.":"Required for the first bucket setup."}</span></label>
              <label>Secret access key<input className="studio-input" name="storageSecretAccessKey" type="password" autoComplete="new-password" required={!project?.storage?.secretKeyConfigured} placeholder={project?.storage?.secretKeyConfigured?"Secret key saved — leave blank to keep":"Enter secret access key"}/><span className="field-help">{project?.storage?.secretKeyConfigured?"Saved securely. Your secret is never returned to the browser.":"Stored encrypted and never returned to the browser."}</span></label>
              <label>Object prefix <span className="optional">Optional</span><input className="studio-input" name="storageKeyPrefix" defaultValue={project?.storage?.keyPrefix||""} placeholder="blog"/><span className="field-help">Folder prefix for this project’s article images.</span></label>
              <label className="check-label"><input type="checkbox" name="storageForcePathStyle" defaultChecked={project?.storage?.forcePathStyle}/><span><strong>Force path-style requests</strong><small>Enable if your S3-compatible provider requires the bucket name in the request path.</small></span></label>
              <label>Image delivery<select className="studio-input" name="storageMode" value={storageMode} onChange={event=>setStorageMode(event.target.value as "proxy"|"public")}><option value="proxy">Private images through website</option><option value="public">Public image URLs</option></select><span className="field-help">Private delivery keeps the bucket private and serves article images through the website.</span></label>
              {storageMode==="public"&&<label>Public base URL<input className="studio-input" name="storagePublicBase" type="url" defaultValue={project?.storage?.publicBase||""} required={!!storageEndpoint.trim()} placeholder="Public address for this bucket’s images"/><span className="field-help">Required for a custom storage endpoint. Use the public bucket or CDN address that readers can access.</span></label>}
              {project&&<div><button className="studio-button secondary" type="button" onClick={testStorage} disabled={working||!project.storageConfigured}>{testingStorage?<LoaderCircle className="spin" size={16}/>:<PlugZap size={16}/>}Test saved bucket</button><p className="field-help">Checks saved settings only. Save changed credentials first. Read-only: no upload, no object writes, and no AI charges.</p>{!project.storageConfigured&&<p className="field-help">Save the bucket settings to enable this test.</p>}</div>}
            </>}
          </>}
          <label className="check-label"><input type="checkbox" name="publisherEnabled" defaultChecked={project?.publisher.enabled}/><span><strong>Enable publishing to this project</strong><small>Every article still needs your approval before delivery.</small></span></label>
          {project && adapter==="successvan-mongodb" && <button className="studio-button secondary" type="button" onClick={testConnection} disabled={working}>{testing ? <LoaderCircle className="spin" size={16}/> : <PlugZap size={16}/>}Test saved connection</button>}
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
      </fieldset>
      <footer className="dialog-footer"><button type="button" className="studio-button secondary" onClick={onClose} disabled={working}>Cancel</button><button type="submit" className="studio-button" disabled={working}>{busy ? <LoaderCircle className="spin" size={16}/> : <Save size={16}/>} {busy ? "Saving…" : project ? "Save project" : "Create project"}</button></footer>
    </form>
  </Modal>;
}
