"use client";

import { useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { articleState, type ArticleSummary, type StudioProject } from "./studio-types";

function dayKey(job: ArticleSummary, projects: StudioProject[]) {
  const instant = job.publication.scheduledFor;
  if (!instant) return job.publication.requestedDate;
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: projects.find(project => project.id === job.projectId)?.publicationTimezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant)); }
  catch { return instant.slice(0, 10); }
}
export default function StudioCalendar({ jobs, projects, onOpen, onCreate }: { jobs: ArticleSummary[]; projects: StudioProject[]; onOpen: (id: string) => void; onCreate: () => void }) {
  const [month, setMonth] = useState(() => { const date = new Date(); return new Date(date.getFullYear(), date.getMonth(), 1); });
  const offset = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const total = Math.ceil((offset + days) / 7) * 7;
  const today = new Date();
  const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(month);
  const planned = jobs.filter(job => ["scheduled", "published", "simulation"].includes(articleState(job)) || job.publication.requestedDate);
  return <section className="surface calendar-surface"><header className="section-bar"><div><h2>{monthLabel}</h2><p>Publication dates follow each project’s timezone.</p></div><div className="calendar-controls"><button className="studio-button secondary small" type="button" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</button><button className="icon-button" type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={18}/></button><button className="icon-button" type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={18}/></button></div></header>
    <div className="calendar-scroll"><div className="calendar-weekdays">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{Array.from({ length: total }, (_, index) => {
      const day = index - offset + 1;
      if (day < 1 || day > days) return <div key={index} className="calendar-cell outside"/>;
      const date = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const articles = planned.filter(job => dayKey(job, projects) === date);
      const isToday = today.getFullYear() === month.getFullYear() && today.getMonth() === month.getMonth() && day === today.getDate();
      return <div className={`calendar-cell${isToday ? " today" : ""}`} key={index}><span className="calendar-day">{day}</span>{articles.slice(0, 3).map(job => <button key={job.id} type="button" className={`calendar-article calendar-${articleState(job)}`} onClick={() => onOpen(job.id)}><span>{projects.find(project => project.id === job.projectId)?.name || "Project"}</span><strong>{job.seo.title || job.topic}</strong></button>)}{articles.length > 3 && <span className="calendar-more">+{articles.length - 3} more</span>}</div>;
    })}</div></div>
    <footer className="calendar-footer"><span><i/>Scheduled <i className="dot-published"/>Published <i className="dot-review"/>Planned draft</span><button type="button" className="text-link" onClick={onCreate}>Plan an article<ArrowUpRight size={15}/></button></footer>
  </section>;
}
