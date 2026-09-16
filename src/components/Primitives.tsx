import type { ReactNode } from "react";
import {HouseGuestExperiencePulse} from "@/components/HouseGuestExperiencePulse";

export function PageHeader({ eyebrow, title, right }: { eyebrow: string; title: string; right?: ReactNode }) {
  return <div className="pagehead"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1></div>{right && <div className="pagehead-right">{right}</div>}</div>;
}

export function Card({ title, meta, children, className = "" }: { title: string; meta?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}><div className="cardhead"><h3>{title}</h3>{meta && <span>{meta}</span>}</div>{children}{title==="House state"&&<HouseGuestExperiencePulse/>}</section>;
}

export function Metric({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return <div className="metricbox"><span>{label}</span><b>{value}</b>{note && <small>{note}</small>}</div>;
}

export function Status({ state }: { state: string }) {
  const tone = state.includes("BLOCK") || state.includes("RISK") || state.includes("VARIANCE") ? "bad" : state.includes("READY") || state.includes("VERIFIED") || state.includes("BALANCED") ? "ok" : "warn";
  return <span className={`status ${tone}`}>{state.replaceAll("_", " ")}</span>;
}
