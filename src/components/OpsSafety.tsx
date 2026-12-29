'use client';

import {useEffect, useRef, useState} from 'react';
import {getClientSecuritySnapshot, isClientSecurityCurrent} from '@/lib/client-security-context';
import type {PublicAlert} from '@/domain/ops-safety';
import styles from './OpsSafety.module.css';

const endpoint = '/api/ops-safety';
const refreshEvent = 'ops-safety-refresh';
const refresh = () => window.dispatchEvent(new Event(refreshEvent));
const stamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Mexico_City', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
});
const time = (at:string) => Number.isFinite(Date.parse(at)) ? stamp.format(new Date(at)) : 'Time unconfirmed';
type Feed = {alerts:PublicAlert[]; canManage:boolean; canView:boolean; now:string};

function useAlerts(enabled:boolean) {
  const [feed, setFeed] = useState<Feed|null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    let active = true;
    let pending:AbortController|undefined;
    async function read() {
      if (document.hidden || pending) return;
      const request = new AbortController();
      pending = request;
      const timeout = setTimeout(() => request.abort(), 10_000);
      try {
        const response = await fetch(endpoint, {cache:'no-store', signal:request.signal});
        const data = await response.json();
        if (!response.ok || response.redirected || !data?.ok || !Array.isArray(data.alerts) ||
            !Number.isFinite(Date.parse(data.now))) throw Error();
        if (active && pending === request) {
          setFeed(data);
          setUnavailable(false);
        }
      } catch {
        // Keep the last known incidents on screen. An outage is never an all-clear.
        if (active && pending === request) setUnavailable(true);
      } finally {
        clearTimeout(timeout);
        if (pending === request) pending = undefined;
      }
    }
    function reload() {
      // A read started before an alert was raised or acknowledged can no longer be trusted.
      pending?.abort();
      pending = undefined;
      void read();
    }
    void read();
    const timer = setInterval(read, 6000);
    document.addEventListener('visibilitychange', read);
    window.addEventListener('focus', read);
    window.addEventListener('pageshow', read);
    window.addEventListener('online', reload);
    window.addEventListener(refreshEvent, reload);
    return () => {
      active = false;
      pending?.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
      window.removeEventListener('focus', read);
      window.removeEventListener('pageshow', read);
      window.removeEventListener('online', reload);
      window.removeEventListener(refreshEvent, reload);
    };
  }, [enabled]);

  function confirmed(action:'ack'|'resolve', saved:PublicAlert) {
    setFeed(current => current && ({...current, alerts:action === 'ack'
      ? current.alerts.map(item => item.id === saved.id ? saved : item)
      : current.alerts.filter(item => item.id !== saved.id)}));
    refresh();
  }
  return {feed, unavailable, confirmed};
}

type Props = {enabled:boolean; signOut:()=>void};
export function OpsSafety({enabled, signOut}:Props) {
  const {feed, unavailable, confirmed} = useAlerts(enabled);
  const [review, setReview] = useState(false);
  const [working, setWorking] = useState('');
  const [sending, setSending] = useState('');
  const [failure, setFailure] = useState('');
  const [receipt, setReceipt] = useState('');
  const [backupAt, setBackupAt] = useState(0);
  const [notes, setNotes] = useState<Record<string,string>>({});
  const modal = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const alerts = feed?.alerts ?? [];
  const waiting = alerts.filter(item => !item.ack);
  const now = feed ? Date.parse(feed.now) : 0;
  const escalated = (item:PublicAlert) => !item.ack && Math.max(now, backupAt) - Date.parse(item.raisedAt) >= 60_000;
  // Keep the escalation deadline even if connectivity drops after the first read.
  const deadline = Math.min(...waiting.filter(item => !escalated(item)).map(item => Date.parse(item.raisedAt) + 60_000));
  useEffect(() => {
    if (!enabled || !Number.isFinite(deadline)) return;
    const timer = setTimeout(() => setBackupAt(deadline), Math.max(0, deadline - now));
    return () => clearTimeout(timer);
  }, [enabled, deadline, now]);
  const backup = waiting.some(escalated);
  // A local return to the report cannot acknowledge an alert, suppress a new one
  // or hide the first backup escalation. Nothing is persisted on this device.
  const signature = waiting.map(item => item.id + (escalated(item) ? '!' : '')).sort().join(',');
  const open = enabled && alerts.length > 0 && (review || (!!signature && signature !== working));

  useEffect(() => {
    if (!working) return;
    const timer = setTimeout(() => setWorking(''), 45_000);
    return () => clearTimeout(timer);
  }, [working]);

  useEffect(() => {
    if (!receipt) return;
    const timer = setTimeout(() => setReceipt(''), 10_000);
    return () => clearTimeout(timer);
  }, [receipt]);

  useEffect(() => {
    if (!alerts.length) {
      setReview(false);
      setNotes({});
      setWorking('');
      setFailure('');
    }
  }, [alerts.length]);

  useEffect(() => {
    const node = modal.current;
    if (!open || !node) return;
    node.showModal();
    title.current?.focus();
    return () => node.close();
  }, [open]);

  async function respond(action:'ack'|'resolve', item:PublicAlert) {
    const authority = getClientSecuritySnapshot();
    if (sending || authority.phase !== 'VERIFIED') return;
    setSending(item.id);
    setFailure('');
    setReceipt('');
    try {
      const response = await fetch(endpoint, {
        method:'POST', headers:{'content-type':'application/json'}, signal:AbortSignal.timeout(15_000),
        body:JSON.stringify({action, id:item.id, note:action === 'resolve' ? notes[item.id]?.trim() : undefined})
      });
      const result = await response.json();
      if (!isClientSecurityCurrent(authority)) return;
      if (!response.ok || !result?.ok || result.alert?.id !== item.id || (action === 'ack' && !result.alert.ack)) {
        setFailure(result?.error || 'Response unconfirmed. Check who is in charge and try again.');
        refresh();
        return;
      }
      confirmed(action, result.alert);
      if (action === 'resolve') {
        setReceipt(item.kind + ' · ' + item.location + ' · Alert resolved. Response saved.');
        setNotes(current => {const next = {...current}; delete next[item.id]; return next;});
      }
    } catch {
      if (isClientSecurityCurrent(authority)) {
        setFailure('Response unconfirmed. Contact management directly and check the alert again.');
        refresh();
      }
    } finally {setSending('');}
  }

  if (!enabled) return null;
  const warning = unavailable && <p role="alert" className={styles.warning}>
    Safety updates unavailable. Contact management directly. <button type="button" onClick={refresh}>Retry</button>
  </p>;
  const feedback = <>{warning}{failure && <p role="alert">{failure}</p>}{receipt && <p role="status">{receipt}</p>}</>;
  if (!open) {
    if (!alerts.length && !unavailable && !receipt) return null;
    const first = waiting[0] ?? alerts[0];
    return <>
      {!!waiting.length && <div className={styles.edge} aria-hidden="true"/>}
      <aside className={styles.dock} aria-live="polite">
        {feedback}
        {first && <button type="button" className={styles.status} data-urgent={!!waiting.length}
          onClick={() => {setReview(!waiting.length); setWorking('');}}>
          <span>{alerts.length > 1 ? alerts.length + ' safety alerts' : first.kind + ' · ' + first.location}</span>
          <strong>{first.ack ? first.ack.by + ' in charge · ' + time(first.ack.at)
            : backup ? 'Call the backup manager now' : 'Waiting for management'}</strong>
          <span aria-hidden="true" className={styles.arrow}/>
        </button>}
      </aside>
    </>;
  }
  return <dialog ref={modal} className={styles.screen} data-urgent={!!waiting.length}
    role="alertdialog" aria-labelledby="ops-safety-title" aria-describedby="ops-safety-guidance" onCancel={event => event.preventDefault()}
    onKeyDown={event => event.stopPropagation()}>
    <div className={styles.content}>
      <div className={styles.label}><i aria-hidden="true"/>House OS · All Ops · {alerts.length} active {alerts.length === 1 ? 'alert' : 'alerts'}</div>
      <h2 tabIndex={-1} ref={title} id="ops-safety-title" aria-live="assertive">
        {backup ? 'Call the backup manager now' : waiting.length ? 'Management needed' : 'Response in progress'}
      </h2>
      {backup && <p className={styles.backup}>No acknowledgment after one minute. House OS shows this alert in the app only.</p>}
      <p id="ops-safety-guidance" className={styles.guidance}>Immediate danger? <a href="tel:911">Call 911 now</a>. Move to safety. Never confront someone alone.</p>
      {feedback}
      <div className={styles.list} aria-live="polite">
        {[...waiting, ...alerts.filter(item => item.ack)].map(item =>
          <section className={styles.incident} key={item.id}>
            <div className={styles.row}>
              <div>
                <h3>{item.kind} · {item.location}</h3>
                <p>Raised by {item.raisedBy} · {time(item.raisedAt)} CDMX</p>
              </div>
              {feed?.canManage && !item.ack && <button type="button" className={styles.primary}
                disabled={!!sending} onClick={() => void respond('ack', item)}>
                {sending === item.id ? 'Confirming…' : 'Take charge'}
              </button>}
            </div>
            <strong>{item.ack ? item.ack.by + ' in charge since ' + time(item.ack.at) + ' CDMX'
              : escalated(item) ? 'Awaiting management · Call backup now' : 'Awaiting management acknowledgment'}</strong>
            {item.kind === 'Bed Bugs' && <p>Keep this room out of use. Confirm containment with Front Desk.</p>}
            {feed?.canView && item.caseId && <a className={styles.link} href={'/operations/guest-care?case=' + encodeURIComponent(item.caseId)}
              target="_blank" rel="noopener noreferrer">Open Guest Care case <span className={styles.arrow} aria-hidden="true"/></a>}
            {feed?.canManage && item.ack && <details className={styles.resolve}>
              <summary>Resolve alert</summary>
              <p>Only resolve once the immediate risk is contained. The guest case and any room holds stay unchanged.</p>
              <label>What action made it safe?
                <textarea rows={3} maxLength={1000} value={notes[item.id] ?? ''} disabled={!!sending}
                  onChange={event => setNotes({...notes, [item.id]:event.target.value})}/>
              </label>
              <button type="button" className={styles.primary} disabled={!!sending || (notes[item.id]?.trim().length ?? 0) < 5}
                onClick={() => void respond('resolve', item)}>{sending === item.id ? 'Saving…' : 'Save response and resolve'}</button>
            </details>}
          </section>)}
      </div>
      <div className={styles.row}>
        <button type="button" className={styles.secondary} onClick={() => {setWorking(signature); setReview(false);}}>Return to work</button>
        <button type="button" className={styles.signOut} onClick={signOut}>Sign out</button>
      </div>
      {!!waiting.length && <p className={styles.hint}>You can finish a report. This alert returns within 45 seconds unless management takes charge.</p>}
    </div>
  </dialog>;
}
