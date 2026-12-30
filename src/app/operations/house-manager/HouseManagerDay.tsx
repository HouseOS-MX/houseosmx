"use client";

import type {WorkBoard} from '@/domain/handover-work';
import HandoverWork, {type SectionActions} from '@/components/HandoverWork';
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAccessSession } from "@/components/AccessGate";
import { canAccessProductionPath } from "@/config/access/production-route-permissions";
import { sections, observations } from "@/domain/house-manager-checklist";
import { checkIds, isOperatingDate, type DayView, type FieldChange } from "@/domain/house-manager-day";
import { useStaffDraft } from "@/lib/use-staff-draft";
import ui from "../operations-review.module.css";
import styles from "./day.module.css";

const sectionTitles = new Map(sections.map(s => [s.gapId, s.title]));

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
  return <div className={`${ui.page} ${styles.page}`}>
    <header className={styles.header}><div><div className="eyebrow">Daily operations</div><h1>House Manager</h1></div>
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
  const [remaining, setRemaining] = useState(false);
  const saving = useRef(false);
  const actions = useRef<SectionActions>(null);
  const [work, setWork] = useState<WorkBoard | null>(null);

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
  const completed = checkIds.filter(id => value(id) === "yes").length;
  const persisted = checkIds.filter(id => saved.fields[id] === "yes").length;
  const notes = observations.filter(note => value(note.id).trim()).length;
  const savedComplete = (section: typeof sections[number]) => section.checks.every(c => saved.fields[c.id] === "yes");
  // Move finished sections only after a save, so editing never rearranges the form.
  const ordered = [...sections].sort((a,b) => Number(savedComplete(a)) - Number(savedComplete(b)));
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
    <section className={styles.progress} aria-label="Daily progress">
      <div>
        <strong>{completed} / {checkIds.length} checks</strong>
        <span>{checkIds.length - completed} remaining{changes.length > 0 && ` · ${persisted} saved`}</span>
      </div>
      <progress aria-label="Checks marked" value={completed} max={checkIds.length} />
      <a href="#daily-notes">Observations · {notes} / {observations.length} ↓</a>
    </section>
    <div className={styles.controls}>
      <div className={ui.toggle} role="group" aria-label="Show checks">
        <button aria-pressed={!remaining} onClick={() => setRemaining(false)}>All checks</button>
        <button aria-pressed={remaining} onClick={() => setRemaining(true)}>Remaining ({checkIds.length - completed})</button>
      </div>
      <div className={styles.save}>
        <span aria-live="polite" className={changes.length ? styles.pending : undefined}>
          {changes.length ? `Unsaved edits · ${changes.length}` : saved.updatedAt ? "Saved by " + saved.updatedBy : "No entry saved for this date"}
        </span>
        <button className="btn primary" disabled={busy || !changes.length || !!conflicts.length} onClick={save}>{busy ? "Saving…" : "Save daily entry"}</button>
      </div>
    </div>
    <div aria-live="polite">{notice}</div>
    {(error || draft.error) && <p role="alert">{error || draft.error}</p>}
    {conflicts.map(({ id }) => <section key={id} className="card">
      <strong>{sectionTitles.get(id) ?? sections.flatMap(s => s.checks).find(c => c.id === id)?.label ?? observations.find(o => o.id === id)?.label}</strong>
      <p>Saved by another editor: {saved.fields[id] || "(empty)"}</p>
      <button className="btn" onClick={() => { draft.forget([id, "base:" + id]); setError(""); }}>Use saved value</button>
      <button className="btn" onClick={() => { draft.change("base:" + id, saved.fields[id] ?? ""); setError(""); }}>Keep my edit</button>
    </section>)}
    <fieldset disabled={busy} className={styles.form}>
      {remaining && completed === checkIds.length && <p role="status">All checks are marked. Choose All checks to review them.</p>}
      {ordered.map((section, index) => {
        const done = section.checks.filter(c => value(c.id) === "yes").length;
        const id = section.gapId;
        const hasNote = !!value(id).trim();
        const modified = draft.fields[id] !== undefined;
        const assignments = work?.rows.filter(row => row.linkedDay === date && row.managerSection?.id === id) || [];
        if (remaining && done === section.checks.length && !hasNote && !modified && !assignments.some(row => !row.closed)) return null;
        return <details className={styles.group} key={section.title} open={remaining || index === 0 || undefined}>
          <summary><strong>{section.title}{(hasNote || modified) && <small className={styles.noteFlag}>{modified ? "Unsaved note" : "Section note"}</small>}</strong><span data-complete={done === section.checks.length}>{done} / {section.checks.length}</span></summary>
          {section.team && <p className={ui.hint}>{section.team}</p>}
          {section.checks.map(({ id, label }) => remaining && value(id) === "yes" ? null : <label key={id} className={styles.check}>
            <input type="checkbox" checked={value(id) === "yes"} onChange={event => edit(id, event.target.checked ? "yes" : "")} />
            <span>{label}{draft.fields[id] !== undefined && <small aria-hidden="true">Unsaved</small>}</span>
          </label>)}
          <div className={styles.note + " " + styles.gap}>
            <label htmlFor={id}><strong>What wasn’t done and why?</strong></label>
            <textarea id={id} rows={2} maxLength={12000} value={value(id)} placeholder="Leave blank if nothing was missed."
              onChange={event => edit(id, event.target.value)} />
            {modified ? <small className={styles.pending}>Unsaved · Use Save daily entry above.</small> :
              hasNote && work?.canCreate && <button type="button" className="btn" onClick={() => actions.current?.start(id)}>Create follow-up</button>}
            {(hasNote || modified) && !work && <small>See Follow-ups below for availability.</small>}
            {assignments.map(row => <button type="button" className="btn" key={row.key} onClick={() => actions.current?.show(row)}>
              {row.title} · {row.owner} · {row.status} →
            </button>)}
          </div>
        </details>;
      })}
      <section id="daily-notes" className={ui.panel}><h2>Daily observations</h2>
        <p>What did guests ask about, enjoy or miss? Record opportunities for the next shift.</p>
        <div className={styles.notes}>
          {observations.map(note => <div key={note.id} className={styles.note}>
            <label htmlFor={note.id}><strong>{note.label}</strong><span>{note.time}</span></label>
            <textarea id={note.id} rows={5} maxLength={12000} value={value(note.id)} onChange={event => edit(note.id, event.target.value)} />
            {draft.fields[note.id] !== undefined && <small className={styles.pending}>Unsaved</small>}
            <details><summary>Observation prompts</summary><ul>{note.prompts.map(prompt => <li key={prompt}>{prompt}</li>)}</ul></details>
          </div>)}
        </div>
      </section>
    </fieldset>
    <HandoverWork day={date} dayEditor={{actions, titles:sectionTitles, onBoard:setWork}}/>
  </>;
}
