export const IDLE_LIMIT_MS = 2 * 60 * 60_000;
const WARNING_MS = 60_000;
export const IDLE_HEADER = 'X-HouseOS-Idle-Scope';
export const IDLE_NOTICE = 'houseos:idle-notice';

export function monitorIdleSession(scope:string, warn:(seconds:number|null)=>void, expire:()=>void) {
  const key = 'houseos:activity:' + scope;
  let timer:ReturnType<typeof setTimeout>;
  let stopped = false, warning = false;
  function read() {
    try { return Number(window.localStorage.getItem(key)) || 0; }
    catch { return 0; } // In-memory deadline still works with storage disabled.
  }
  function save() {
    try { window.localStorage.setItem(key, String(last)); } catch {}
  }
  // Recover the existing deadline on navigation, browser restart or iPad wake.
  // Only a new login gets a new scope. Status polling must never extend it.
  let last = read();
  if (!last || last > Date.now()) { last = Date.now(); save(); }

  function check(event?:Event, active = false) {
    if (stopped) return;
    clearTimeout(timer);
    const now = Date.now();
    const shared = read();
    if (shared > last && shared <= now) last = shared;
    if (now - last >= IDLE_LIMIT_MS) {
      event?.preventDefault();
      event?.stopImmediatePropagation();
      stop();
      expire();
      return;
    }
    if (active) { last = now; save(); }
    const left = last + IDLE_LIMIT_MS - now;
    const show = left <= WARNING_MS;
    if (show || warning) warn(show ? Math.ceil(left / 1000) : null);
    warning = show;
    timer = setTimeout(check, show ? Math.min(left, 1000) : left - WARNING_MS);
  }
  function activity(event:Event) {
    if (!event.isTrusted || warning) return;
    check(event, true);
  }
  function storage(event:StorageEvent) {
    if (event.key === key) check();
  }
  const inputs = ['pointerdown','keydown','input','wheel','touchstart'];
  function stop() {
    stopped = true;
    clearTimeout(timer);
    for (const type of inputs) window.removeEventListener(type, activity, true);
    window.removeEventListener('focus', check);
    window.removeEventListener('pageshow', check);
    window.removeEventListener('storage', storage);
    document.removeEventListener('visibilitychange', check);
  }
  for (const type of inputs) window.addEventListener(type, activity, true);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', check);
  window.addEventListener('storage', storage);
  document.addEventListener('visibilitychange', check);
  check();
  return {scope, stop, stay:()=>check(undefined, true)};
}
