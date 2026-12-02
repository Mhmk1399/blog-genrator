"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowUpRight, Feather, X } from "lucide-react";
import { stateLabels } from "./studio-types";

export function StudioMark({ small = false }: { small?: boolean }) {
  return <span className={`studio-mark${small ? " small" : ""}`} aria-hidden="true"><Feather strokeWidth={1.7}/></span>;
}
export function StatusPill({ state }: { state: string }) {
  return <span className={`status-pill status-${state}`}><span/>{stateLabels[state] || state.replaceAll("-", " ")}</span>;
}
export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-mark"><Feather size={24} strokeWidth={1.4}/></span><h3>{title}</h3><p>{children}</p>{action}</div>;
}
export function Modal({ title, eyebrow, children, onClose, wide = false, busy = false }: { title: string; eyebrow?: string; children: ReactNode; onClose: () => void; wide?: boolean; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  return <dialog ref={ref} className={`studio-dialog${wide ? " dialog-wide" : ""}`} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div className="dialog-inner"><header className="dialog-header"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2 id={titleId}>{title}</h2></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose} disabled={busy}><X size={20}/></button></header>{children}</div>
  </dialog>;
}
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="text-link" href={href} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={15}/></a>;
}
