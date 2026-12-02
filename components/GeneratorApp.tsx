"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, CalendarDays, CalendarClock, Check, CheckCheck, ChevronDown, ChevronRight, CircleCheck, CircleDot, Database, Feather, FileText, Globe2, LayoutDashboard, LoaderCircle, LockKeyhole, LogOut, Menu, MoreHorizontal, PenLine, Plus, RefreshCw, Search, Send, Settings2, ShieldCheck, Sparkles, Workflow, X } from "lucide-react";
import ArticleComposer from "./ArticleComposer";
import ArticleEditor from "./ArticleEditor";
import ProjectForm from "./ProjectForm";
import ContentStrategy from "./ContentStrategy";
import GenerationPlans from "./GenerationPlans";
import StudioCalendar from "./StudioCalendar";
import { EmptyState, StatusPill, StudioMark } from "./StudioPrimitives";
import { articleState, displayDate, errorMessage, publicationDate, siteHost, type DashboardData, type StudioArticle, type StudioProject } from "./studio-types";

type View = "overview" | "articles" | "calendar" | "projects" | "settings";
const navigation = [{ id: "overview", label: "Overview", icon: LayoutDashboard }, { id: "articles", label: "Articles", icon: FileText }, { id: "calendar", label: "Calendar", icon: CalendarDays }, { id: "projects", label: "Projects", icon: Globe2 }, { id: "settings", label: "Settings", icon: Settings2 }] as const;
const viewCopy: Record<View, { title: string; subtitle: string }> = {
  overview: { title: "Your publishing desk.", subtitle: "Every project, every draft, and the next story worth sharing." },
  articles: { title: "The article library.", subtitle: "A home for every idea, from first draft to published story." },
  calendar: { title: "A little planning. More publishing.", subtitle: "See what’s coming and give every story its moment." },
  projects: { title: "Different projects. One workspace.", subtitle: "Connect your sites, set their voice, and keep everything together." },
  settings: { title: "Everything, connected.", subtitle: "Your writing, review and publishing connections at a glance." },
};

export default function GeneratorApp() {
  const [adminKey, setAdminKey] = useState("");
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [checking, setChecking] = useState(true);
  const [now, setNow] = useState(0);
  const [loginBusy, setLoginBusy] = useState(false);
  const [locking, setLocking] = useState(false);
  const [view, setView] = useState<View>("overview");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [loginError, setLoginError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [composer, setComposer] = useState(false);
  const [strategyProject, setStrategyProject] = useState<StudioProject | null>(null);
  const [projectForm, setProjectForm] = useState<StudioProject | "new" | null>(null);
  const [openArticle, setOpenArticle] = useState<{ job: StudioArticle; previewUrl?: string } | null>(null);
  const [openingId, setOpeningId] = useState("");
  const started = useRef(false);
  const api = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(adminKey ? { authorization: `Bearer ${adminKey}` } : {}), ...init?.headers }, cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "The request could not be completed.");
    return data as T;
  }, [adminKey]);
  const load = useCallback(async () => {
    const data = await api<DashboardData>("/api/dashboard", { signal: AbortSignal.timeout(15000) });
    setDashboard(data);
    return data;
  }, [api]);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function boot() {
      try {
        if (window.location.hash.startsWith("#open=")) {
          const code = window.location.hash.slice(6);
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
          try{await api("/api/local-session", { method: "POST", body: JSON.stringify({ code }), signal: AbortSignal.timeout(10000) });}
          catch{await api("/api/local-session",{method:"POST",body:JSON.stringify({local:true}),signal:AbortSignal.timeout(10000)});}
        }else if(["localhost","127.0.0.1","[::1]"].includes(window.location.hostname)){
          // The loopback-only launcher can establish a browser session without exposing an admin key.
          await api("/api/local-session",{method:"POST",body:JSON.stringify({local:true}),signal:AbortSignal.timeout(10000)}).catch(()=>undefined);
        }
        await load();
      } catch (error) {
        const message = errorMessage(error);
        if (message !== "Unauthorized") setLoginError(message);
      } finally { setChecking(false); }
    }
    void boot();
  }, [api, load]);
  useEffect(() => {
    if (!dashboard) return;
    const interval = window.setInterval(() => { void load().catch(() => undefined); }, 30000);
    return () => window.clearInterval(interval);
  }, [dashboard, load]);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setNow(Date.now()));
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => { window.cancelAnimationFrame(frame); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.error ? 12000 : 6500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginBusy) return;
    const form = event.currentTarget;
    const key = String(new FormData(form).get("adminKey") || "").trim();
    setLoginBusy(true); setLoginError("");
    try {
      const data = await api<DashboardData>("/api/dashboard", { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
      setAdminKey(key); setDashboard(data); form.reset();
    } catch (error) { setLoginError(errorMessage(error) === "Unauthorized" ? "That key isn’t recognised. Check your admin key and try again." : errorMessage(error)); }
    finally { setLoginBusy(false); }
  }
  async function lockWorkspace() {
    if (locking) return;
    setLocking(true);
    try {
      await api("/api/local-session", { method: "DELETE" });
      setAdminKey(""); setDashboard(null); setOpenArticle(null); setComposer(false); setProjectForm(null); setLoginError("");
    } catch (error) { setToast({ text: `Could not lock the workspace: ${errorMessage(error)}`, error: true }); }
    finally { setLocking(false); }
  }
  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try { await load(); setToast({ text: "Workspace is up to date." }); }
    catch (error) { setToast({ text: errorMessage(error), error: true }); }
    finally { setRefreshing(false); }
  }
  async function showArticle(id: string) {
    if (openingId) return;
    setOpeningId(id);
    try { setOpenArticle(await api<{ job: StudioArticle; previewUrl?: string }>(`/api/jobs/${id}`)); }
    catch (error) { setToast({ text: errorMessage(error), error: true }); }
    finally { setOpeningId(""); }
  }
  function updateArticle(job: StudioArticle) {
    setDashboard(current => current ? { ...current, jobs: current.jobs.map(item => item.id === job.id ? { ...job, imageCount: job.images.length } : item) } : current);
  }
  function createArticle() {
    if (!dashboard?.projects.length) { setProjectForm("new"); return; }
    setComposer(true);
  }
  function navigate(next: View) { setView(next); setMobileMenu(false); }
  if (!dashboard) return <div className="login-page"><div className="login-brand"><StudioMark/><span>draft<span className="brand-light">studio</span><i/></span></div><div className="login-content"><section className="login-editorial"><span className="eyebrow">A quieter way to publish</span><h1>Good ideas deserve<br/>to make it <em>out there.</em></h1><p>Your projects. Your voice. A little help with the writing.<br/>Bring your entire publishing process into one thoughtful workspace.</p><div className="login-process"><span><PenLine size={17}/>Create</span><i/><span><EyeIcon/>Review</span><i/><span><Send size={17}/>Publish</span></div><div className="login-editorial-footer"><span className="mini-line"/>Words with purpose. Published with care.</div></section><section className="login-card"><span className="login-lock"><LockKeyhole size={23}/></span><p className="eyebrow">Your private workspace</p><h2>Welcome to your desk.</h2><p className="login-description">Sign in to pick up where you left off.</p>{checking ? <div className="login-loading" role="status"><LoaderCircle className="spin" size={22}/>Opening your workspace…</div> : <form onSubmit={signIn}><label>Admin key<input type="password" className="studio-input" name="adminKey" placeholder="Enter your workspace key" required autoComplete="off" autoFocus disabled={loginBusy}/></label>{loginError && <p className="inline-message error" role="alert">{loginError}</p>}<button type="submit" className="studio-button full" disabled={loginBusy}>{loginBusy ? <LoaderCircle size={17} className="spin"/> : null}{loginBusy ? "Opening…" : "Open workspace"}<ArrowRight size={17}/></button></form>}<div className="login-note"><ShieldCheck size={16}/><span>Your key stays in this browser session.</span></div><p className="login-local">On your Mac? Open without a key using <code>npm run editor</code>.</p></section></div><footer className="login-footer"><span>Built for your next chapter.</span><span>Private by design<LockKeyhole size={12}/></span></footer></div>;

  const { projects, jobs, integrations } = dashboard;
  const scopedJobs = jobs.filter(job => !projectFilter || job.projectId === projectFilter);
  const scopedProjects = projects.filter(project => !projectFilter || project.id === projectFilter);
  const reviewCount = scopedJobs.filter(job => ["review", "draft"].includes(articleState(job))).length;
  const scheduledCount = scopedJobs.filter(job => articleState(job) === "scheduled").length;
  const publishedCount = scopedJobs.filter(job => articleState(job) === "published").length;
  const filteredJobs = scopedJobs.filter(job => (statusFilter === "all" || (statusFilter === "review" ? ["review", "draft"].includes(articleState(job)) : articleState(job) === statusFilter)) && `${job.seo.title} ${job.topic} ${projects.find(project => project.id === job.projectId)?.name}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const upcoming = scopedJobs.filter(job => articleState(job) === "scheduled").sort((a, b) => (a.publication.scheduledFor || "").localeCompare(b.publication.scheduledFor || "")).slice(0, 3);
  const recent = filteredJobs.slice(0, view === "overview" ? 5 : 100);
  const currentNav = navigation.find(item => item.id === view)!;
  const localPreview = /localhost|127\.0\.0\.1/.test(integrations.appUrl || "");
  const heartbeatTime = integrations.workerHeartbeat ? new Date(integrations.workerHeartbeat).getTime() : 0;
  const heartbeatAge = heartbeatTime ? now - heartbeatTime : Infinity;
  const workerLive = Number.isFinite(heartbeatAge) && heartbeatAge >= -30000 && heartbeatAge < 30000;
  const workerLabel = integrations.workerError ? "Needs attention" : workerLive ? "Live" : heartbeatTime ? "Stale" : "Not started";
  const workerDescription = integrations.workerError ? `The worker reported: ${integrations.workerError}` : workerLive ? `Heartbeat received ${Math.max(0, Math.round(heartbeatAge / 1000))} seconds ago. Telegram replies and due articles are being checked.` : heartbeatTime ? `Last heartbeat ${displayDate(integrations.workerHeartbeat, true, "UTC")} UTC. The worker is no longer reporting. Start it to resume background processing.` : "No worker heartbeat has been received. Start the worker to process Telegram replies and release due articles.";
  return <div className="studio-shell">
    {mobileMenu && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileMenu(false)}/>}
    <aside className={`studio-sidebar${mobileMenu ? " is-open" : ""}`}>
      <a className="studio-brand" href="#" onClick={event => { event.preventDefault(); navigate("overview"); }} aria-label="Draft Studio overview"><StudioMark/><span>draft<span className="brand-light">studio</span><i/></span></a>
      <div className="workspace-switch"><span className="workspace-avatar">W</span><span><strong>My workspace</strong><small>Personal workspace</small></span><ChevronDown size={15}/></div>
      <p className="nav-caption">WORKSPACE</p>
      <nav aria-label="Main navigation">{navigation.map(item => <button key={item.id} className={`nav-item${view === item.id ? " active" : ""}`} onClick={() => navigate(item.id)} aria-current={view === item.id ? "page" : undefined}><item.icon size={18} strokeWidth={1.7}/><span>{item.label}</span>{item.id === "articles" && <small>{jobs.length}</small>}{view === item.id && <span className="nav-active-dot"/>}</button>)}</nav>
      <div className="sidebar-connections"><span className="nav-caption">YOUR CONNECTIONS</span><button onClick={() => navigate("settings")}><span className={`health-dot${integrations.database.configured ? " healthy" : ""}`}/><span>Article database</span><Database size={14}/></button><button onClick={() => navigate("settings")}><span className={`health-dot${integrations.telegram.configured && integrations.telegram.enabled ? " healthy" : ""}`}/><span>Telegram reviews</span><Send size={14}/></button></div>
      <div className="sidebar-bottom"><div className="sidebar-note"><Feather size={19}/><p>A place for ideas.<br/><strong>A path to published.</strong></p></div><div className="owner-row"><span className="owner-avatar">Y</span><span><strong>Your workspace</strong><small>Private & secure</small></span><button className="icon-button" aria-label="Lock workspace" title="Lock workspace" onClick={lockWorkspace} disabled={locking}>{locking ? <LoaderCircle size={15} className="spin"/> : <LogOut size={15}/>}</button></div></div>
    </aside>
    <div className="studio-main"><header className="topbar"><div className="topbar-breadcrumb"><button className="icon-button mobile-menu-button" aria-label="Open navigation" onClick={() => setMobileMenu(true)}><Menu size={21}/></button><span>Workspace</span><ChevronRight size={13}/><strong><currentNav.icon size={14}/>{currentNav.label}</strong></div><div className="topbar-actions"><span className="private-tag"><LockKeyhole size={12}/>Private workspace</span><button className="icon-button" aria-label="Refresh workspace" title="Refresh workspace" onClick={refresh} disabled={refreshing}><RefreshCw size={17} className={refreshing ? "spin" : ""}/></button><span className="topbar-avatar">Y</span></div></header>
      <main className="page-content"><div className="page-heading"><div><p className="eyebrow">{view === "overview" ? "CREATE. REVIEW. PUBLISH." : "DRAFT STUDIO"}</p><h1>{viewCopy[view].title}</h1><p>{viewCopy[view].subtitle}</p></div><button className="studio-button" onClick={view === "projects" ? () => setProjectForm("new") : createArticle}><Plus size={18}/>{view === "projects" ? "Connect project" : "New article"}</button></div>
        {view !== "settings" && <div className="scope-bar"><div className="project-scope"><Globe2 size={16}/><select aria-label="Filter by project" value={projectFilter} onChange={event => setProjectFilter(event.target.value)}><option value="">All projects</option>{projects.map(project => <option value={project.id} key={project.id}>{project.name}</option>)}</select><ChevronDown size={14}/></div><span className="scope-count">{view === "projects" ? `${scopedProjects.length} ${scopedProjects.length === 1 ? "project" : "projects"}` : `${scopedJobs.length} ${scopedJobs.length === 1 ? "article" : "articles"} in your workspace`}</span><span className="sync-note"><CircleCheck size={13}/>Saved to your workspace</span></div>}
        {view === "overview" && <>
          <section className="metrics-strip" aria-label="Publishing statistics">{[{ value: scopedJobs.length, label: "Total articles", icon: FileText, hint: "Every story, in one place" }, { value: reviewCount, label: "Awaiting review", icon: PenLine, hint: "Ready for your perspective" }, { value: scheduledCount, label: "Scheduled", icon: CalendarClock, hint: "Good things on the way" }, { value: publishedCount, label: "Published", icon: CheckCheck, hint: "Out there, doing their work" }].map(metric => <div className="metric" key={metric.label}><div><span>{metric.label}</span><metric.icon size={17}/></div><strong>{metric.value.toString().padStart(2, "0")}</strong><p>{metric.hint}</p></div>)}</section>
          <div className="overview-feature-row"><section className="workflow-panel"><div className="workflow-top"><span className="eyebrow">A LITTLE HELP. YOUR FINAL SAY.</span><span className="workflow-tag"><ShieldCheck size={12}/>You’re in control</span></div><h2>Less busywork.<br/>More stories worth sharing.</h2><p>Turn one idea into a complete article, review it your way,<br className="desktop-break"/> and publish to the right project. All from here.</p><button className="workflow-cta" onClick={createArticle}>Let’s write your next article<ArrowUpRight size={17}/></button><div className="workflow-steps">{[{ label: "Your idea", icon: PenLine }, { label: "AI draft", icon: Sparkles }, { label: "Your approval", icon: ShieldCheck }, { label: "Published", icon: Send }].map((step, index) => <div key={step.label}><span>{index + 1}</span><step.icon size={14}/><strong>{step.label}</strong>{index < 3 && <ArrowRight size={13}/>}</div>)}</div></section><section className="surface upcoming-panel"><header className="section-bar"><div><span className="eyebrow">ON THE HORIZON</span><h2>Coming up next</h2></div><CalendarDays size={19}/></header>{upcoming.length ? <div className="upcoming-list">{upcoming.map(job => <button key={job.id} onClick={() => showArticle(job.id)} className="upcoming-item"><span className="date-tile"><small>{publicationDate(job.publication.scheduledFor, projects.find(project => project.id === job.projectId)?.publicationTimezone).month}</small><strong>{publicationDate(job.publication.scheduledFor, projects.find(project => project.id === job.projectId)?.publicationTimezone).day}</strong></span><span><small>{projects.find(project => project.id === job.projectId)?.name}</small><strong>{job.seo.title || job.topic}</strong><span>{publicationDate(job.publication.scheduledFor, projects.find(project => project.id === job.projectId)?.publicationTimezone).time} · {projects.find(project => project.id === job.projectId)?.publicationTimezone || "UTC"}<ArrowUpRight size={13}/></span></span></button>)}</div> : <div className="upcoming-empty"><span className="calendar-outline"><CalendarDays size={31} strokeWidth={1.2}/></span><h3>Your calendar has room.</h3><p>Approve a draft and choose a date.<br/>We’ll keep your next story right here.</p></div>}<button className="upcoming-footer" onClick={() => navigate("calendar")}>View publishing calendar<ArrowRight size={15}/></button></section></div>
        </>}
        {(view === "overview" || view === "articles") && <section className="surface library-section"><header className="section-bar"><div><h2>{view === "overview" ? "Fresh from your desk" : "All articles"}<span className="count-label">{filteredJobs.length}</span></h2><p>{view === "overview" ? "Your latest drafts, and where they’re headed." : "Find, refine and publish your next piece."}</p></div>{view === "overview" && <button className="text-link" onClick={() => navigate("articles")}>View all articles<ArrowUpRight size={15}/></button>}</header><div className="library-toolbar"><div className="filter-tabs" role="group" aria-label="Filter article status">{[{ id: "all", label: "All articles" }, { id: "review", label: "In review" }, { id: "scheduled", label: "Scheduled" }, { id: "published", label: "Published" }].map(filter => <button key={filter.id} className={statusFilter === filter.id ? "active" : ""} onClick={() => setStatusFilter(filter.id)} aria-pressed={statusFilter === filter.id}>{filter.label}{filter.id === "review" && reviewCount > 0 && <small>{reviewCount}</small>}</button>)}</div><label className="article-search"><Search size={16}/><input aria-label="Search articles" placeholder="Find an article…" value={query} onChange={event => setQuery(event.target.value)}/>{query && <button className="icon-button" aria-label="Clear search" onClick={() => setQuery("")}><X size={13}/></button>}</label></div>
          {!recent.length ? <EmptyState title={query || statusFilter !== "all" ? "No stories match just yet." : "Your first story starts here."}>{query || statusFilter !== "all" ? "Try another search or choose a different status." : "Choose a project, share an idea, and turn it into a draft you’ll be proud to publish."}{!query && statusFilter === "all" && <button className="studio-button secondary" onClick={createArticle}><Plus size={16}/>Create your first article</button>}</EmptyState> : <div className="article-table-wrap"><table className="article-table"><thead><tr><th>Article<ArrowDown size={12}/></th><th>Project</th><th>Status</th><th>Quality</th><th>Publish date</th><th><span className="sr-only">Open article</span></th></tr></thead><tbody>{recent.map(job => <tr key={job.id}><td className="article-title-cell"><span className={`article-type-icon article-icon-${articleState(job)}`}><FileText size={19} strokeWidth={1.6}/></span><span><button onClick={() => showArticle(job.id)} disabled={!!openingId}>{job.seo.title || job.topic}</button><small>{job.useOpenAI ? "AI-assisted draft" : "Local draft"}<i/>{displayDate(job.updatedAt)}</small></span></td><td data-label="Project"><span className="table-project"><span style={{ background: projectColor(projects.findIndex(project => project.id === job.projectId)) }}/>{projects.find(project => project.id === job.projectId)?.name || "Unknown project"}</span></td><td data-label="Status"><StatusPill state={articleState(job)}/></td><td data-label="Quality">{job.score ? <span className="table-score"><span className={job.score.total >= 80 ? "score-high" : "score-medium"}/>{job.score.total}<small>/100</small></span> : <span className="muted">—</span>}</td><td className="table-date" data-label="Publish date">{publicationDate(job.publication.scheduledFor || job.publication.requestedDate, projects.find(project => project.id === job.projectId)?.publicationTimezone).date}{(job.publication.scheduledFor || job.publication.requestedTime) && <small>{job.publication.scheduledFor ? publicationDate(job.publication.scheduledFor, projects.find(project => project.id === job.projectId)?.publicationTimezone).time : job.publication.requestedTime}<span className="timezone-label">{projects.find(project => project.id === job.projectId)?.publicationTimezone || "UTC"}</span></small>}</td><td className="table-open"><button className="icon-button" onClick={() => showArticle(job.id)} disabled={!!openingId} aria-label={`Open ${job.seo.title || job.topic}`}>{openingId === job.id ? <LoaderCircle className="spin" size={17}/> : <ArrowUpRight size={17}/>}</button></td></tr>)}</tbody></table></div>}
          {view === "articles" && filteredJobs.length > 100 && <div className="library-limit">Showing the latest 100 matching articles. Refine your search to find older stories.</div>}
        </section>}
        {view === "calendar" && <><GenerationPlans projects={scopedProjects} onEdit={setStrategyProject}/><StudioCalendar jobs={scopedJobs} projects={projects} onOpen={showArticle} onCreate={createArticle}/></>}
        {view === "projects" && <GenerationPlans projects={scopedProjects} onEdit={setStrategyProject}/>}
        {view === "projects" && <div className="project-grid">{!scopedProjects.length ? <section className="surface empty-projects"><EmptyState title="Bring your first project along." action={<button className="studio-button" onClick={() => setProjectForm("new")}><Plus size={17}/>Connect a project</button>}>Save its voice, connect its database, and start publishing with a clear process.</EmptyState></section> : scopedProjects.map((project, index) => { const items = jobs.filter(job => job.projectId === project.id); return <article className="project-card surface" key={project.id}><div className="project-card-top"><span className="project-avatar" style={{ background: projectColor(index) }}>{project.name.slice(0, 1).toUpperCase()}</span><button className="icon-button" aria-label={`Settings for ${project.name}`} onClick={() => setProjectForm(project)}><MoreHorizontal size={20}/></button></div><h2>{project.name}</h2><a href={project.siteUrl} target="_blank" rel="noreferrer" className="project-host">{siteHost(project.siteUrl)}<ArrowUpRight size={13}/></a><p className="project-audience">{project.audience || "Ready for your next story."}</p><div className="project-connection"><span className={`health-dot${project.connectionConfigured ? " healthy" : ""}`}/>{project.connectionConfigured ? "Database connected" : "Connection needed"}<span>{project.publisher.enabled ? "Publishing enabled" : "Publishing off"}</span></div><button type="button" className="project-strategy-link" onClick={()=>setStrategyProject(project)}><TargetIcon/>{project.generationCycle?.enabled?project.generationCycle.postsPerWeek+(project.generationCycle.postsPerWeek===1?" article / week":" articles / week"):"Plan keywords & weekly drafts"}<ArrowUpRight size={14}/></button><div className="project-stats"><span><strong>{items.length}</strong>articles</span><span><strong>{items.filter(job => articleState(job) === "scheduled").length}</strong>scheduled</span><span><strong>{items.filter(job => articleState(job) === "published").length}</strong>published</span></div><footer><button className="text-link" onClick={() => setProjectForm(project)}>Project settings<Settings2 size={15}/></button><button className="project-write" aria-label={`Write for ${project.name}`} onClick={() => { setProjectFilter(project.id); setComposer(true); }}><Plus size={18}/></button></footer></article>; })}<button className="connect-project-card" onClick={() => setProjectForm("new")}><span><Plus size={23}/></span><strong>A new place to publish.</strong><p>Connect another project</p><ArrowUpRight size={17}/></button></div>}
        {view === "settings" && <div className="settings-layout"><section className="surface integrations-panel"><header className="section-bar"><div><h2>Your publishing toolkit</h2><p>Configured connections for this workspace.</p></div><Workflow size={21}/></header><IntegrationRow icon={Database} title="Article database" description={integrations.database.configured ? `${integrations.database.kind} · ${integrations.database.name}` : "A database connection is needed to store your articles."} good={integrations.database.configured} label={integrations.database.configured ? "Connected" : "Not configured"}/><IntegrationRow icon={Sparkles} title="OpenAI" description={integrations.openai.configured ? `Text and image generation ready · ${integrations.openai.provider === "openai" ? "AI enabled by default" : "Local generation by default"}` : "Add your OpenAI API key to generate articles and images."} good={integrations.openai.configured} label={integrations.openai.configured ? "Configured" : "Not configured"}/><IntegrationRow icon={Send} title="Telegram reviews" description={integrations.telegram.configured ? `${integrations.telegram.mode || "Review delivery"} · ${integrations.telegram.enabled ? "Delivery enabled" : "Delivery disabled"}` : "A bot token and review chat are needed to send approval requests."} good={integrations.telegram.configured && integrations.telegram.enabled} label={integrations.telegram.configured && integrations.telegram.enabled ? "Enabled" : "Setup needed"}/><IntegrationRow icon={CalendarClock} title="Scheduled publishing" description={integrations.runner.enabled ? "Delivery is globally enabled. Background worker health is shown separately below." : "Delivery is globally disabled. Enable it before releasing approved articles."} good={integrations.runner.enabled} label={integrations.runner.enabled ? "Enabled" : "Disabled"}/><IntegrationRow icon={Workflow} title="Background worker" description={workerDescription} good={workerLive && !integrations.workerError} label={workerLabel}/><IntegrationRow icon={Globe2} title="Private preview links" description={integrations.appUrl || "Set your application address to share private previews."} good={!!integrations.appUrl && !localPreview} label={localPreview ? "Local only" : integrations.appUrl ? "Configured" : "Not configured"}/></section><aside className="settings-aside"><section className="settings-note"><ShieldCheck size={22}/><h3>Your approval comes first.</h3><p>Generating a draft or sending a Telegram review never publishes an article. Only an explicit approval delivers it to your project.</p></section><section className="surface settings-help"><h3>Keep the workflow moving</h3><p>Run the background worker for Telegram approvals and scheduled releases.</p><code>npm run worker</code><p>For remote Telegram previews, use a publicly reachable application address. A local address opens only on this computer.</p><button className="text-link" onClick={() => navigate("projects")}>Manage project connections<ArrowUpRight size={15}/></button></section></aside></div>}
        <footer className="page-footer"><span><StudioMark small/>A place for your next good idea.</span><span>Draft Studio<span className="footer-separator"/>Your words. Your call.</span></footer>
      </main>
    </div>
    {toast && <div className={`studio-toast${toast.error ? " toast-error" : ""}`} role={toast.error ? "alert" : "status"}>{toast.error ? <CircleDot size={18}/> : <CircleCheck size={18}/>}<span>{toast.text}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => setToast(null)}><X size={16}/></button></div>}
    {composer && <ArticleComposer projects={projects} initialProject={projectFilter} integrations={integrations} api={api} onClose={() => setComposer(false)} onCreated={(job, previewUrl) => { setComposer(false); setDashboard(current => current ? { ...current, jobs: [{ ...job, imageCount: job.images.length }, ...current.jobs.filter(item => item.id !== job.id)] } : current); setOpenArticle({ job, previewUrl }); setToast({ text: "Your draft is ready. Make it yours." }); }}/>}
    {projectForm && <ProjectForm project={projectForm === "new" ? undefined : projectForm} api={api} onClose={() => setProjectForm(null)} onSaved={project => { setDashboard(current => current ? { ...current, projects: current.projects.some(item => item.id === project.id) ? current.projects.map(item => item.id === project.id ? project : item) : [...current.projects, project] } : current); setProjectForm(null); setToast({ text: "Project settings saved." }); }}/>}
    {strategyProject && <ContentStrategy project={strategyProject} api={api} onClose={()=>setStrategyProject(null)} onSaved={(project,keepOpen)=>{setDashboard(current=>current?{...current,projects:current.projects.map(item=>item.id===project.id?project:item)}:current);setStrategyProject(keepOpen?project:null);setToast({text:keepOpen?"Website analysis saved. Review the findings in your content plan.":"Content plan saved. Your approval remains required for publication."});}}/>}
    {openArticle && <ArticleEditor key={openArticle.job.id} article={openArticle.job} project={projects.find(project => project.id === openArticle.job.projectId)} initialPreviewUrl={openArticle.previewUrl} api={api} onClose={() => setOpenArticle(null)} onUpdate={updateArticle}/>}
  </div>;
}
function projectColor(index: number) { return ["#b1c9a8", "#e4c69e", "#a4bfce", "#cebbd3", "#d8b7ac"][Math.max(0, index) % 5]; }
function EyeIcon() { return <Search size={17}/>; }
function IntegrationRow({ icon: Icon, title, description, good, label }: { icon: typeof Database; title: string; description: string; good: boolean; label: string }) {
  return <div className="integration-row"><span className={`integration-icon${good ? " configured" : ""}`}><Icon size={21} strokeWidth={1.6}/></span><div><h3>{title}</h3><p>{description}</p></div><span className={`integration-status${good ? " configured" : ""}`}>{good ? <Check size={13}/> : <CircleDot size={12}/>} {label}</span></div>;
}

function TargetIcon(){return <PenLine size={15}/>;}
