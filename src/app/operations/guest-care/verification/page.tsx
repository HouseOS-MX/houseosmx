'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAccessSession } from '@/components/AccessGate';
import { screeningRights, type CheckDetail, type Restriction, type ScreeningBoard, type ScreeningCase } from '@/domain/guest-screening';
import ui from '../../operations-review.module.css';
import styles from './verification.module.css';

const endpoint = '/api/guest-screening';
const stamp = (value?: string | null) => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString('en-US', { timeZone: 'America/Mexico_City', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  : 'Unavailable';
const field = (form: FormData, name: string) => String(form.get(name) || '').trim();
const stage = { IN_HOUSE: 'In house', TODAY: 'Arriving today', UPCOMING: 'Upcoming', MANUAL: 'Walk-in' };
const basis = { PROFILE: 'Cloudbeds guest profile', NAME_DOB: 'Name and date of birth', NAME: 'Name only', STAFF: 'Recognized by staff' };
const policy = { REVIEW: 'Check on arrival', DENY: 'Deny after verification' };
const reviewState = { ...policy, PENDING: 'Pending review', DECLINED: 'Declined', REVOKED: 'Revoked', EXPIRED: 'Expired' };
const responseText = { MATCH: 'Identity matched', DIFFERENT: 'Different person reported', UNSURE: 'Identity uncertain', UPHELD: 'Restriction upheld' };
const submitLabel = {
  recognize: 'Alert manager', remove: 'Confirm start',
  approve: 'Confirm approval', decline: 'Confirm decline', renew: 'Confirm renewal', revoke: 'Confirm revocation',
  removeImage: 'Confirm removal', clear: 'Confirm clearance', override: 'Confirm exception', uphold: 'Confirm restriction',
  handled: 'Confirm handled', dismiss: 'Confirm no action', flag: 'Save arrival flag', request: 'Request review', check: 'Check guest', upload: 'Upload image',
};
type FormAction = keyof typeof submitLabel;
type Subject = Pick<CheckDetail, 'id' | 'version'>;
type Command = { action: string; id?: string; version?: number; [field: string]: unknown };
type BoardActions = {
  busy: boolean; manage: boolean; today: string;
  open: (id: string, action: FormAction) => void; active: { id: string; action: FormAction } | null;
  cancel: () => void; show: (subject: Subject) => void; send: (command: Command) => void;
};
const target = ({ id, version }: Subject) => ({ id, version });
const post = (body: Command, signal?: AbortSignal) => fetch(endpoint, {
  method: 'POST', cache: 'no-store', signal, headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ ...body, operationId: crypto.randomUUID() }),
});

function readImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => reject(new Error('Choose a readable image.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function Editor({ actions, id, subject, referral, inHouse }: {
  actions: BoardActions; id: string; subject?: Subject; referral?: ScreeningCase; inHouse?: boolean;
}) {
  const [key, setKey] = useState('');
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const action = actions.active?.id === id ? actions.active.action : null;
  useEffect(() => { if (action) formRef.current?.scrollIntoView({ block: 'nearest' }); }, [action]);
  if (!action) return null;
  const manual = action === 'request' && !key;
  const reason = action !== 'check' && action !== 'upload';
  const dateReview = action === 'approve' || action === 'renew';
  const tomorrow = new Date(Date.parse(actions.today) + 86400000).toISOString().slice(0, 10);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || reading || actions.busy) return;
    const form = new FormData(event.currentTarget);
    const command: Command = { action, ...(subject && target(subject)), ...(referral && { caseId: referral.id }) };
    setProblem('');
    if (reason) {
      command.reason = field(form, 'reason');
      if (String(command.reason).length < 6) return setProblem('Give a reason of at least six characters.');
    }
    if (action === 'recognize') {
      command.name = field(form, 'name');
      command.savedName = field(form, 'savedName');
      command.inHouse = form.has('inHouse');
      if (field(form, 'reservationID')) command.reservationID = field(form, 'reservationID');
    }
    if (action === 'request' && key) command.key = key;
    if (manual || action === 'check' || action === 'flag') {
      command.name = field(form, 'name');
      if (field(form, 'birthDate')) command.birthDate = field(form, 'birthDate');
      if (manual) command.verified = form.has('verified');
      if (field(form, 'reservationID')) command.reservationID = field(form, 'reservationID');
    }
    if (dateReview) {
      if (action === 'approve') command.policy = field(form, 'policy');
      command.reviewOn = field(form, 'reviewOn');
      if (field(form, 'expiresOn')) command.expiresOn = field(form, 'expiresOn');
    }
    if (action === 'upload') {
      const file = form.get('image');
      if (!(file instanceof File) || !['image/jpeg','image/webp','image/png'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024)
        return setProblem('Choose a JPEG, PNG or WebP image up to 2 MB.');
      setReading(true);
      try { command.image = await readImage(file); }
      catch { setProblem('The image could not be read. Choose another file.'); return; }
      finally { setReading(false); }
      if (!formRef.current) return;
      command.redacted = form.has('redacted');
    }
    actions.send(command);
  }
  return <form ref={formRef} className={styles.form} onSubmit={submit} autoComplete="off">
    {action === 'request' && referral && referral.people.length > 0 && <label>Person on this reservation
      <select value={key} onChange={e => setKey(e.target.value)}>
        <option value="">Enter a verified person manually</option>
        {referral.people.map((person, i) => {
          const ambiguous = referral.people.some(other => other !== person && other.name.localeCompare(person.name, 'en', { sensitivity: 'base' }) === 0);
          return <option key={person.key} disabled={ambiguous} value={person.key}>{person.name} · {ambiguous ? 'Same name · verify manually' : 'Guest ' + (i + 1)}</option>;
        })}
      </select>
    </label>}
    {action === 'recognize' && <>
      <p>Pause check-in. If the previous name is unknown, call the duty manager now to check the private list.</p>
      <div className={styles.fields}>
        <label>Name used today<input name="name" required maxLength={120}/></label>
        <label>Name on the blacklist<input name="savedName" required maxLength={120}/></label>
        <label>Reservation reference (optional)<input name="reservationID" maxLength={80}/></label>
      </div>
      <label className={styles.check}><input name="inHouse" type="checkbox"/>Already checked in</label>
      <p>A matching record opens a red alert. Verify identity privately before making a decision.</p>
    </>}
    {action === 'remove' && <p>Start the removal process for this visit. Coordinate with security and record the outcome separately. House OS does not contact security or change Cloudbeds.</p>}
    {action === 'flag' && <p>Save a name and reason now. No booking needed. A name match prompts a private ID check. Only a manager can decide whether to refuse a stay.</p>}
    {(manual || action === 'check' || action === 'flag') && <>
      <div className={styles.fields}>
        <label>Full name<input name="name" required maxLength={120} /></label>
        <label>Date of birth{!manual && ' (optional)'}<input name="birthDate" type="date" max={actions.today} required={manual}/></label>
        {action === 'check' && <label>Reservation reference (optional)<input name="reservationID" maxLength={80}/></label>}
      </div>
      {manual && !referral && <p>For a verified identity. This request stays pending until approved. To flag a name for arrival now, use Add person manually.</p>}
      {manual && referral && <p>If two people share a name, verify the specific guest’s name and date of birth against their ID.</p>}
      {manual && <label className={styles.check}><input name="verified" type="checkbox" required/>I verified this person against their ID</label>}
      {action === 'check' && <p>Check the name on the ID, including for arrivals without a reservation. If the identity is unclear, choose Unsure and contact a manager.</p>}
    </>}
    {dateReview && <div className={styles.fields}>
      {action === 'approve' && <label>Policy<select name="policy" required><option value="REVIEW">Check on arrival</option><option value="DENY">Deny after verification</option></select></label>}
      <label>Review date<input name="reviewOn" type="date" min={tomorrow} required/></label>
      <label>Expiry date<input name="expiresOn" type="date" min={tomorrow}/></label>
    </div>}
    {action === 'upload' && <>
      <p>Redact document numbers, machine-readable lines, barcodes, addresses and signatures before upload. The image stays on file until a manager removes it.</p>
      <label>Redacted image<input type="file" name="image" required accept="image/jpeg,image/png,image/webp"/></label>
      <label className={styles.check}><input type="checkbox" name="redacted" required/>I confirm this image is redacted and authorized</label>
    </>}
    {action === 'removeImage' && <p>This permanently removes the saved image. The review history remains.</p>}
    {action === 'override' && <p>Allow this stay only. The restriction remains on file for future checks.</p>}
    {reason && <>
      <label>Reason<textarea name="reason" rows={2} minLength={6} required maxLength={600}/></label>
      <p>{inHouse && 'Include how the alert was missed at arrival and the action taken. '}Keep ID numbers and document details out of notes.</p>
    </>}
    {problem && <div role="alert">{problem}</div>}
    <div className={styles.buttons}>
      <button className="btn dark" disabled={actions.busy || reading}>{reading ? 'Reading image…' : submitLabel[action]}</button>
      <button type="button" className="btn" onClick={actions.cancel} disabled={reading || actions.busy}>Cancel</button>
    </div>
  </form>;
}

function IdViewer({ subject, close, owner }: { subject: Subject; close: () => void; owner: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [email, setEmail] = useState(owner);
  const controller = useRef<AbortController | null>(null);
  const image = useRef('');
  const hide = useCallback(() => {
    controller.current?.abort();
    if (image.current) URL.revokeObjectURL(image.current);
    image.current = '';
  }, []);
  const exit = useCallback(() => { hide(); close(); }, [hide, close]);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    const concealed = () => { if (document.hidden) exit(); };
    window.addEventListener('blur', exit);
    window.addEventListener('pagehide', exit);
    document.addEventListener('visibilitychange', concealed);
    return () => {
      hide();
      node?.close();
      window.removeEventListener('blur', exit);
      window.removeEventListener('pagehide', exit);
      document.removeEventListener('visibilitychange', concealed);
    };
  }, [hide, exit]);
  useEffect(() => {
    if (!url) return;
    const timer = window.setTimeout(exit, 30000);
    return () => window.clearTimeout(timer);
  }, [exit, url]);
  async function view(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    event.currentTarget.reset();
    const credentials = email ? { email: field(form, 'email'), password: String(form.get('password')) } : { pin: field(form, 'pin') };
    const request = new AbortController();
    controller.current = request;
    setBusy(true); setProblem('');
    try {
      const response = await post({ action: 'view', ...target(subject), ...credentials }, request.signal);
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/webp')) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.error || 'Image unavailable. Check your credentials.');
      }
      const blob = await response.blob();
      if (request.signal.aborted || document.hidden) return;
      image.current = URL.createObjectURL(blob);
      setUrl(image.current);
    } catch (e) {
      if (!request.signal.aborted) setProblem(e instanceof Error ? e.message : 'Unable to display the image.');
    } finally { setBusy(false); }
  }
  return <dialog className={styles.viewer} ref={dialog} onCancel={exit} aria-label="Private ID image">
    <div className={styles.row}><strong>Private ID image</strong><button className="btn" onClick={exit}>{url ? 'Hide image' : 'Cancel'}</button></div>
    {url ? <><p>Hidden after 30 seconds or when you leave this window.</p>
      <img src={url} alt="Redacted identity reference" draggable={false} onContextMenu={e => e.preventDefault()}/></>
    : <form className={styles.form} autoComplete="off" onSubmit={view}>
      <p>Shield the screen from guests. Verify with your own credentials.</p>
      {email ? <><label>Email<input type="email" name="email" required/></label><label>Password<input type="password" name="password" autoComplete="off" required/></label></>
        : <label>Personal PIN<input type="password" inputMode="numeric" name="pin" autoComplete="off" required/></label>}
      {problem && <div role="alert">{problem}</div>}
      <div className={styles.buttons}><button className="btn dark" disabled={busy}>{busy ? 'Verifying…' : 'Show image'}</button>
        {owner && <button className="btn" disabled={busy} type="button" onClick={() => setEmail(!email)}>{email ? 'Use PIN' : 'Use email'}</button>}
      </div>
    </form>}
  </dialog>;
}

function AlertCard({ item, actions }: { item: CheckDetail; actions: BoardActions }) {
  const send = (action: string) => actions.send({ ...target(item), action });
  const open = (action: FormAction) => actions.open(item.id, action);
  const inside = item.stage === 'IN_HOUSE' || item.reportedInHouse;
  const decision = item.response === 'UPHELD';
  return <article className={styles.card} data-tone={item.tone} data-alert-id={item.id} id={'entry-' + item.id}>
    <div className={styles.row}>
      <div className={styles.tag}>{inside ? stage.IN_HOUSE : stage[item.stage]} · {basis[item.basis]}</div>
      <span>{item.ack ? 'Acknowledged by ' + item.ack.by + ' · ' + stamp(item.ack.at) : item.tone === 'amber' ? 'Verify privately' : 'Awaiting manager'}</span>
    </div>
    <div className={styles.row}><h3>{item.name}</h3><span>{item.reservationID} {item.checkIn} {item.checkOut && ' – ' + item.checkOut}</span></div>
    <p>On file · <strong>{item.savedName}</strong> · {policy[item.policy]} · {stamp(item.raisedAt)}</p>
    <div className={styles.instruction}>
      <strong>{item.removalStarted ? 'Removal in progress' : decision ? 'Restriction upheld' : inside ? 'Contact the duty manager now' : 'Pause check-in in Cloudbeds'}</strong>
      <p>{item.removalStarted ? 'The duty manager and security handle the removal. Do not approach the guest alone. Record the outcome when finished.'
        : inside ? 'Verify identity privately. Do not approach the guest alone. Coordinate with security and record how the arrival check was missed.'
        : decision ? 'Follow the manager’s decision. Record the outcome after handling the guest.'
        : 'Compare the guest’s ID privately. A name alone cannot establish identity. House OS does not block Cloudbeds.'}</p>
    </div>
    {!item.hasImage && <p>No saved image. Check the original ID privately.</p>}
    {item.response && !decision && <strong>{responseText[item.response]} · Manager decision pending</strong>}
    <div className={styles.buttons}>
      {actions.manage && !item.ack && <button className="btn dark" onClick={() => send('ack')}>Acknowledge</button>}
      {!inside && !item.arrived && item.stage !== 'MANUAL' && <button className="btn" onClick={() => send('arrived')}>Guest has arrived</button>}
      {item.hasImage && <button className="btn" onClick={() => actions.show(target(item))}>View ID image</button>}
      {!decision && <>
        {item.response !== 'MATCH' && <button className="btn dark" onClick={() => send('match')}>Same person</button>}
        <button className="btn" onClick={() => send('different')}>Different person</button>
        <button className="btn" onClick={() => send('unsure')}>Unsure</button>
      </>}
    </div>
    {actions.manage && <div className={styles.buttons}>
      {decision ? <button className="btn dark" onClick={() => open('handled')}>Record outcome</button> : <>
        {item.response === 'MATCH' && <button className="btn dark" onClick={() => open('uphold')}>Uphold restriction</button>}
        {item.response === 'MATCH' && item.confirmed && item.tone === 'red' && (inside || item.arrived) &&
          <button className="btn dark" onClick={() => open('remove')}>Start removal</button>}
        {!item.confirmed && <button className="btn" onClick={() => open('clear')}>Clear mismatch</button>}
        <button className="btn" onClick={() => open('override')}>Allow exception</button>
      </>}
    </div>}
    <Editor key={actions.active?.action} id={item.id} subject={item} actions={actions} inHouse={inside}/>
  </article>;
}

function ReviewCard({ item, actions }: { item: Restriction; actions: BoardActions }) {
  const pending = item.state === 'PENDING';
  const active = item.state === 'DENY' || item.state === 'REVIEW';
  const due = active && item.reviewOn && item.reviewOn <= actions.today;
  const open = (action: FormAction) => actions.open(item.id, action);
  return <article className={styles.card} data-review-id={item.id} id={'entry-' + item.id}>
    <div className={styles.row}><h3>{item.name}</h3><span className={styles.tag}>{reviewState[item.state]}{due && ' · Review due'}</span></div>
    <p>{item.birthDate && 'DOB ' + item.birthDate + ' · '}{item.by} · {stamp(item.createdAt)}
      {item.caseId && <> · <Link href={'/operations/guest-care?case=' + encodeURIComponent(item.caseId)}>Open case</Link></>}</p>
    <p>{item.reason}</p>
    {active && <p>{item.reviewOn && 'Review ' + item.reviewOn + ' · '}{item.expiresOn ? 'Expires ' + item.expiresOn : 'No expiry date'}</p>}
    <div className={styles.buttons}>
      {actions.manage && pending && <><button className="btn dark" onClick={() => open('approve')}>Approve</button>
        <button className="btn" onClick={() => open('decline')}>Decline</button></>}
      {actions.manage && active && <><button className="btn" onClick={() => open('renew')}>Renew</button>
        <button className="btn" onClick={() => open('revoke')}>Revoke</button></>}
      {!item.hasImage && (pending || active && actions.manage) && <button className="btn" onClick={() => open('upload')}>Add ID image</button>}
      {item.hasImage && actions.manage && <>
        {(pending || active) && <button className="btn" onClick={() => actions.show(target(item))}>View ID image</button>}
        <button className="btn" onClick={() => open('removeImage')}>Remove image</button>
      </>}
      {item.hasImage && !actions.manage && <span>Image saved</span>}
    </div>
    <Editor key={actions.active?.action} id={item.id} subject={item} actions={actions}/>
  </article>;
}

function Board({ requested, alert, owner }: { requested: string; alert: string; owner: boolean }) {
  const [board, setBoard] = useState<ScreeningBoard | null>(null);
  const [active, setActive] = useState<BoardActions['active']>(null);
  const [viewer, setViewer] = useState<Subject | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [focus, setFocus] = useState(alert || requested);
  const [loading, setLoading] = useState(true);
  const serial = useRef(0);
  const sending = useRef(false);
  const close = useCallback(() => setViewer(null), []);
  const load = useCallback(async () => {
    const turn = ++serial.current;
    setLoading(true);
    try {
      const response = await fetch(endpoint + (requested ? '?case=' + encodeURIComponent(requested) : ''), { cache: 'no-store' });
      const result = await response.json().catch(() => null);
      if (turn !== serial.current) return;
      if (!response.ok || !result?.ok || !result.canVerify || !Array.isArray(result.reviews)) {
        throw new Error(result?.error || 'Guest Blacklist could not be loaded.');
      }
      setBoard(result);
      setProblem('');
    } catch (e) {
      if (turn !== serial.current) return;
      setBoard(null); setActive(null); close();
      setProblem(e instanceof Error ? e.message : 'Guest Blacklist unavailable. Contact the duty manager.');
    } finally { if (turn === serial.current) setLoading(false); }
  }, [requested, close]);
  useEffect(() => { void load(); return () => { serial.current++; }; }, [load]);
  useEffect(() => {
    if (busy || viewer || active) return;
    const refresh = () => { if (!document.hidden && !sending.current) void load(); };
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [busy, viewer, active, load]);
  useEffect(() => {
    if (!board || !focus || loading) return;
    const node = document.getElementById('entry-' + focus);
    if (node) {
      const details = node.closest('details');
      if (details) details.open = true;
      node.scrollIntoView({ block: 'center' });
      node.animate?.([{ outline: '3px solid #c5703c' }, { outline: '3px solid transparent' }], 2000);
    }
    setFocus('');
  }, [board, focus, loading]);
  async function send(command: Command) {
    if (sending.current) return;
    sending.current = true;
    serial.current++;
    setBusy(true); setLoading(false); setProblem(''); setMessage('');
    try {
      const response = await post(command);
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) {
        if (response.status === 401 || response.status === 403 || response.status === 409) {
          setActive(null); await load();
        }
        setProblem(result?.error || 'Action unconfirmed. Refresh and check the record before retrying.');
        return;
      }
      setActive(null);
      setMessage(result.message || 'Saved.');
      window.dispatchEvent(new Event('guest-screening-change'));
      await load();
      setFocus(result.id || command.id || '');
    } catch {
      setProblem('Action unconfirmed. Refresh and check the record before retrying.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const manage = !!board?.canManage;
  const actions: BoardActions = {
    busy, manage, today: board?.today || '', active, show: setViewer, send,
    open: (id, action) => { serial.current++; setLoading(false); setMessage(''); setProblem(''); setActive({ id, action }); },
    cancel: () => { setActive(null); setProblem(''); },
  };
  const names = new Map([...board?.reviews ?? [], ...board?.alerts ?? [], ...board?.recent ?? []].map(r => [r.id, r.name]));
  const pending = board?.reviews.filter(r => r.state === 'PENDING') ?? [];
  const registry = board?.reviews.filter(r => r.state === 'DENY' || r.state === 'REVIEW') ?? [];
  const archived = board?.reviews.filter(r => !pending.includes(r) && !registry.includes(r)) ?? [];
  const reviews = (items: Restriction[]) => items.map(item => <ReviewCard key={item.id} item={item} actions={actions}/>);
  const recent = board?.recent ?? [];
  return <main className={ui.page + ' ' + styles.page}>
    <header className={ui.header}>
      <div><Link href="/operations/guest-care" className={styles.tag}>← Guest Care · Private</Link>
        <h1>Guest Blacklist</h1></div>
      <button className="btn" disabled={busy || loading || !!active} onClick={() => { setMessage(''); void load(); }}>Refresh</button>
    </header>
    {(busy || message || problem) && <div role={problem ? 'alert' : 'status'} className={styles.notice}>
      <span>{busy ? 'Saving…' : [message, problem].filter(Boolean).join(' ')}</span>
      {!busy && board && <button className="btn" onClick={() => { setMessage(''); setProblem(''); }}>Dismiss</button>}
    </div>}
    {!board && loading && <p role="status">Checking saved guest records…</p>}
    {board && <>
      <div className={ui.summary}>
        <div><b>{board.alerts.length}</b><span>Open alerts</span></div>
        <div><b>{board.pending}</b><span>{manage ? 'Needs review' : 'My pending requests'}</span></div>
        {manage && <div><b>{board.active}</b><span>Active entries</span></div>}
        <div><b>{stamp(board.asOf)}</b><span>Cloudbeds · Mexico City</span></div>
      </div>
      {(!board.fresh || !board.complete) && <div className={styles.warning} role="status">
        <strong>{board.fresh ? 'Some guest details are missing.' : 'Cloudbeds records are out of date or unavailable.'}</strong>{' '}
        Check each person manually and confirm with management before issuing keys.
      </div>}
      <fieldset className={styles.stack} disabled={busy}>
        <div className={styles.buttons}>
          <button className="btn dark" onClick={() => actions.open('manual', 'check')}>Check walk-in</button>
          <button className="btn" onClick={() => actions.open('manual', 'recognize')}>Recognized under another name</button>
          {manage && <>
            <button className="btn dark" onClick={() => actions.open('manual', 'flag')}>Add person manually</button>
            <button className="btn" onClick={() => actions.open('manual', 'request')}>Request restriction</button>
          </>}
          <span>Keep this screen out of guest view.</span>
        </div>
        <Editor key={active?.action} id="manual" actions={actions}/>
        <section className={styles.stack}>
          <h2>Identity checks · {board.alerts.length}</h2>
          {alert && !names.has(alert) && <p>This alert is no longer available. Ask the duty manager to confirm the outcome.</p>}
          {!board.alerts.length && <p>No open alerts. Verify each guest’s ID before issuing keys.</p>}
          {board.alerts.map(item => <AlertCard key={item.id} item={item} actions={actions}/>)}
        </section>
        {manage && <section className={styles.stack}><h2>Active entries · {registry.length}</h2>
          {registry.length ? reviews(registry) : <p>No arrival flags or restrictions.</p>}
        </section>}
        {requested && !board.cases.some(c => c.id === requested) && <p>The requested case is unavailable for review.</p>}
        {board.cases.length > 0 && <section className={styles.stack}><h2>Guest Care referrals · {board.cases.length}</h2>
          {board.cases.map(item => <article key={item.id} className={styles.card} data-case-id={item.id} id={'entry-' + item.id}>
            <div className={styles.row}><h3>{item.label}</h3><span>{stamp(item.time)} · {item.reservationID}</span></div>
            <p>Select the individual involved. A shared reservation can include several guests.</p>
            <div className={styles.buttons}>
              <button className="btn dark" onClick={() => actions.open(item.id, 'request')}>Select person</button>
              {manage && !board.history.some(e => e.id === item.id && e.action === 'No restriction requested')
                && ![...pending, ...registry].some(r => r.caseId === item.id)
                && <button className="btn" onClick={() => actions.open(item.id, 'dismiss')}>No action</button>}
              <Link href={'/operations/guest-care?case=' + encodeURIComponent(item.id)}>Open case</Link>
            </div>
            <Editor key={active?.action} id={item.id} referral={item} actions={actions}/>
          </article>)}
        </section>}
        {pending.length > 0 && <section className={styles.stack}>
          <h2>{manage ? 'Pending reviews' : 'My pending requests'} · {pending.length}</h2>
          {reviews(pending)}
        </section>}
        {recent.length > 0 && <section className={styles.stack}><h2>Closed in the last 24 hours</h2>
          {recent.map(item => <div key={item.id} className={styles.row} id={'entry-' + item.id}>
            <strong>{item.name} · {item.reservationID}</strong><span>{item.result}</span>
          </div>)}
        </section>}
        <details className={ui.reference}>
          <summary>History</summary>
          {archived.length > 0 && <section className={styles.stack}><h2>Past reviews</h2>{reviews(archived)}</section>}
          {!board.history.length && <p>No recorded actions.</p>}
          {board.history.map((entry, index) => <div className={styles.log} key={index}>
            <div className={styles.row}><strong>{names.get(entry.id) && names.get(entry.id) + ' · '}{entry.action}</strong>
              <span>{entry.by} · {stamp(entry.at)}</span></div>
            {entry.reason && <p>{entry.reason}</p>}
          </div>)}
        </details>
      </fieldset>
      {viewer && <IdViewer close={close} subject={viewer} owner={owner}/>}
    </>}
  </main>;
}

function AuthorizedBoard() {
  const { user, profile, verification } = useAccessSession();
  const search = useSearchParams();
  const requested = search?.get('case') || '', alert = search?.get('alert') || '';
  const rights = screeningRights(user, profile);
  if (verification !== 'AUTHENTICATED' || !rights.verify) return <p className={ui.page} role="status">Sign in with Guest Blacklist access to continue.</p>;
  return <Board key={JSON.stringify([user.id, rights.manage, requested, alert])} requested={requested} alert={alert} owner={user.role === 'Owner'}/>;
}

export default function GuestVerificationPage() {
  return <Suspense fallback={<p role="status">Opening Guest Blacklist…</p>}><AuthorizedBoard/></Suspense>;
}
