"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAccessSession } from "@/components/AccessGate";
import { canAccessProductionPath } from "@/config/access/production-route-permissions";
import { sections, observations } from "@/domain/house-manager-checklist";
import { checkIds, isOperatingDate, type DayView, type FieldChange } from "@/domain/house-manager-day";
import { useStaffDraft } from "@/lib/use-staff-draft";
import styles from "./day.module.css";

export default function HouseManagerDay({ today }: { today: string }) {
  const { profile } = useAccessSession();
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get("date");
    if (isOperatingDate(selected) && selected <= today) setDate(selected);
  }, [today]);
  function selectDate(selected: string) {
    if (!isOperatingDate(selected) || selected > today) return;
    setDate(selected);
    const url = new URL(window.location.href);
    url.searchParams.set("date", selected);
    window.history.replaceState(window.history.state, "", url);
  }
  if (!canAccessProductionPath(profile, "/operations/house-manager")) return <p>House Manager access required.</p>;
  return <div className={styles.page}>
    <header className={styles.header}><h1>House Manager</h1>
      <label>Operating date <input type="date" value={date} max={today} disabled={saving}
        onChange={event => selectDate(event.target.value)} /></label>
    </header>
    {date===today&&canAccessProductionPath(profile,"/operations")&&<Link prefetch={false} href="/operations/automation#department-progress">Today’s department progress &amp; exceptions →</Link>}
    <DayEditor key={date} date={date} onSaving={setSaving} />
  </div>;
}

function DayEditor({ date, onSaving }: { date: string; onSaving: (value: boolean) => void }) {
  const draft = useStaffDraft("house-manager:" + date);
  const [view, setView] = useState<DayView | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/house-manager?date=" + date, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        if (!controller.signal.aborted) { setView(data); setError(""); }
      } catch {
        if (!controller.signal.aborted) setError("Could not load the saved entry for this day.");
      }
    }
    void load();
    return () => controller.abort();
  }, [date, retry]);

  if (!view) return <p role="status">{error || "Loading daily entry…"} {error && <button className="btn" onClick={() => setRetry(retry + 1)}>Retry</button>}</p>;
  const saved = view;
  const changes: FieldChange[] = Object.keys(draft.fields).filter(id => !id.startsWith("base:")).map(id => ({
    id, before: draft.fields["base:" + id] ?? "", after: draft.fields[id],
  }));
  const conflicts = changes.filter(({ id, before, after }) => (saved.fields[id] ?? "") !== before && (saved.fields[id] ?? "") !== after);
  const value = (id: string) => draft.fields[id] ?? saved.fields[id] ?? "";
  function edit(id: string, next: string) {
    setNotice("");
    if (next === (saved.fields[id] ?? "")) draft.forget([id, "base:" + id]);
    else draft.update({ [id]: next, ["base:" + id]: draft.read()["base:" + id] ?? saved.fields[id] ?? "" });
  }
  async function save() {
    if (saving.current || !changes.length || conflicts.length) return;
    saving.current = true; setBusy(true); onSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/house-manager", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, changes }),
      });
      const data = await response.json();
      if (!response.ok) { if (data.current) setView(data.current); throw Error(data.error); }
      setView(data); draft.clear(); setNotice("Daily entry saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Save unconfirmed. Try again."); }
    finally { saving.current = false; setBusy(false); onSaving(false); }
  }
  return <>
    <div className={styles.controls}>
      <strong>{checkIds.filter(id => value(id) === "yes").length} / {checkIds.length} checks</strong>
      <span>{changes.length ? "Unsaved edits" : saved.updatedAt ? "Saved by " + saved.updatedBy : "No entry saved for this date"}</span>
      <button className="btn primary" disabled={busy || !changes.length || !!conflicts.length} onClick={save}>{busy ? "Saving…" : "Save daily entry"}</button>
    </div>
    <div aria-live="polite">{notice}</div>
    {(error || draft.error) && <p role="alert">{error || draft.error}</p>}
    {conflicts.map(({ id }) => <section key={id} className="card">
      <strong>{sections.flatMap(s => s.checks).find(c => c.id === id)?.label ?? observations.find(o => o.id === id)?.label}</strong>
      <p>Saved by another editor: {saved.fields[id] || "(empty)"}</p>
      <button className="btn" onClick={() => { draft.forget([id, "base:" + id]); setError(""); }}>Use saved value</button>
      <button className="btn" onClick={() => { draft.change("base:" + id, saved.fields[id] ?? ""); setError(""); }}>Keep my edit</button>
    </section>)}
    <fieldset disabled={busy} className={styles.form}>
      {sections.map((section, index) => <details className="card" key={section.title} open={index === 0 || undefined}>
        <summary><strong>{section.title}</strong><span>{section.checks.filter(c => value(c.id) === "yes").length} / {section.checks.length}</span></summary>
        {section.team && <p>{section.team}</p>}
        {section.checks.map(({ id, label }) => <label key={id} className={styles.check}>
          <input type="checkbox" checked={value(id) === "yes"} onChange={event => edit(id, event.target.checked ? "yes" : "")} />{label}
        </label>)}
      </details>)}
      <section className="card"><h2>Daily observations</h2>
        <p>Record what guests are doing, discussing and planning, and opportunities to improve their stay or participation.</p>
        {observations.map(note => <div key={note.id} className={styles.note}>
          <label htmlFor={note.id}><strong>{note.label}</strong> · {note.time}</label>
          <details><summary>Observation prompts</summary><ul>{note.prompts.map(prompt => <li key={prompt}>{prompt}</li>)}</ul></details>
          <textarea id={note.id} rows={4} maxLength={12000} value={value(note.id)} onChange={event => edit(note.id, event.target.value)} />
        </div>)}
      </section>
    </fieldset>
  </>;
}
