import type {AuditRecord} from "@/domain/types";
import type {SystemAuditEntry} from "@/server/audit-ledger";

const zone = "America/Mexico_City";
const calendar = new Intl.DateTimeFormat("en-CA", {timeZone: zone, year:"numeric", month:"2-digit", day:"2-digit"});
const clock = new Intl.DateTimeFormat("en-GB", {timeZone: zone, hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
const heading = new Intl.DateTimeFormat("en-US", {timeZone:"UTC", weekday:"long", month:"short", day:"numeric", year:"numeric"});

export const dayLabel = (day:string) => day === "undated" ? "Date unavailable" : heading.format(new Date(day+"T12:00:00Z"));
export const fold = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const words = (s:string) => s.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").trim().toLowerCase();
const sentence = (s:string) => s.charAt(0).toUpperCase()+s.slice(1);

const labels:Record<string,string> = {
  UPDATE_EVENT_RESULTS:"Updated event results", UPDATE_SCHEDULE:"Updated schedule",
  UPDATE_USER:"Updated user profile", CREATE_USER:"Created user profile",
  SET_USER_ACCESS:"Changed user access", FRONT_DESK_AUTOMATION:"Front Desk automation",
  CLOUDBEDS_VERIFY:"Cloudbeds verification", CLOUDBEDS_REJECT:"Cloudbeds rejection",
  CLOUDBEDS_TURNOVER_FAILURE:"Cloudbeds turnover failure", DAY_ROLLOVER:"Started a new operating day",
  ROSTER:"Roster", BAR_CHECKLIST_COMPLETED:"Completed bar checklist",
};

// Classify the work from recorded fields, never from a staff member's name or free text.
const departments:[string,RegExp][] = [
  ["Front Desk", /^(front desk|reception|check in|check out|arrivals?|departures?|cloudbeds (verify|reject))\b/],
  ["Housekeeping", /^(cleaning|housekeeping|turnover|cloudbeds turnover|bed inspection|room status)\b/],
  ["Maintenance", /^maintenance\b/],
  ["Bar", /^(bar|parrot inventory|drink counter)\b/],
  ["Events", /^(events?|activities|activity|calendar events?)\b/],
  ["Guest care", /^guest(s| care| cases?)?\b/],
  ["Money", /^(cash|payments?|expenses?|finance|money|accounting)\b/],
  ["Schedule", /^(schedule|roster|published roster|shifts?)\b/],
  ["People & access", /^(users?|access|people|permissions)\b/],
  ["Standards", /^standards?\b/],
  ["Approvals", /^approvals?\b/],
  ["Handover", /^handovers?\b/],
];
function areas(action:string,scope:string,keys:string[]) {
  const hints = [action,scope.split(":")[0],...keys].map(s=>words(s).replace(/^(update|set|create|delete|publish) /,""));
  const found = departments.filter(([,pattern])=>hints.some(h=>pattern.test(h))).map(([name])=>name);
  return found.length ? found : ["General"];
}

function describe(action:string,keys:string[]) {
  const changed=keys.map(words).join(", ");
  if(action==="UPDATE_SHARED_STATE") return changed ? "Updated "+changed : "Updated shared records";
  return Object.hasOwn(labels,action) ? labels[action] : sentence(words(action)) || "Action unavailable";
}

function entry(row:SystemAuditEntry|AuditRecord) {
  const system="action" in row;
  const kind=system?"System log":"Operations";
  const action=system?row.action:row.type;
  const keys=system?row.changedKeys:[];
  const scope=system?row.scope:"";
  const actor=(system&&row.actorName?.trim())||row.actor||"Not recorded";
  const target=system?row.target:"";
  const note=system?row.note:row.record;
  const when=row.occurredAt&&/(?:Z|[+-]\d\d:\d\d)$/i.test(row.occurredAt)?Date.parse(row.occurredAt):NaN;
  const dated=Number.isFinite(when);
  const day=dated?calendar.format(when):"undated";
  const time=dated?clock.format(when):system?"—":row.time||"—";
  const title=describe(action,keys);
  const groups=areas(action,scope,keys);
  const context=system?(action==="UPDATE_SCHEDULE"?sentence(keys.map(k=>words(k).replace(/^schedule /,"")).join(", ")):""):row.record;
  const search=fold([actor,row.actor,title,action,note,scope,target,row.source,...keys,...groups,kind,time,day,context].join(" "));
  return {id:kind+"-"+row.id,kind,day,time,when:dated?when:-Infinity,actor,title,context,groups,search,row};
}

export type Entry = ReturnType<typeof entry>;
export function recentEntries(ledger:SystemAuditEntry[],history:AuditRecord[]) {
  return [...ledger.map(entry),...history.slice(0,100).map(entry)].sort((a,b)=>b.when-a.when);
}
export const initialFilters={query:"",day:"",department:"",actor:"",kind:""};
export function matchingEntries(entries:Entry[],filters:typeof initialFilters) {
  const terms=fold(filters.query).split(/\s+/);
  return entries.filter(r=>(!filters.kind||r.kind===filters.kind)&&(!filters.day||r.day===filters.day)
    &&(!filters.actor||r.actor===filters.actor)&&(!filters.department||r.groups.includes(filters.department))
    &&terms.every(term=>r.search.includes(term)));
}
export function byDay(entries:Entry[]) {
  const days=new Map<string,Entry[]>();
  for(const item of entries){
    if(!days.has(item.day)) days.set(item.day,[]);
    days.get(item.day)!.push(item);
  }
  return Array.from(days);
}
