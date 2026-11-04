import {projectBirthdayPresence,latestBirthdayPresence,type BirthdayPresenceEvidence} from '@/domain/birthday-presence';
import {ClientSecurityChangedError,SourceAuthorizationError,getClientSecuritySnapshot,isClientSecurityCurrent,rejectCurrentAuthorization,subscribeClientSecurity} from "./client-security-context";
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {hasNewerBirthdayCheck,type TodayBirthdayEvidence} from '@/domain/birthday-source';
export const OVERVIEW_DOB_REFRESH_MS=10*60*1000;
export const OVERVIEW_DOB_POPULATION_REFRESH_MS=60*1000;
/** Schedule from the canonical attempt, not from the eventual response arrival. */
export function nextBirthdayRefreshDelay(value:{dobSync?:{lastAttemptAt?:string|null;lastConfirmedAt?:string|null}}|null,now=Date.now()){
 const stamp=Date.parse(value?.dobSync?.lastAttemptAt??value?.dobSync?.lastConfirmedAt??'');
 return Number.isFinite(stamp)?Math.max(60_000,Math.min(OVERVIEW_DOB_REFRESH_MS,stamp+OVERVIEW_DOB_REFRESH_MS-now)):60_000;
}

/** Keep birthday confirmation ordering independent of country and population updates. */
export function chooseBirthdayProjection<T extends {date?:string;retained?:boolean;birthdays?:unknown[];upcomingBirthdays?:unknown[];dobSync?:{lastConfirmedAt?:string|null;todayCheck?:TodayBirthdayEvidence};birthdayPresence?:BirthdayPresenceEvidence;birthdayHistory?:unknown[]}>(current:T|null,incoming:T):T{
 if(!current||incoming.date&&current.date!==incoming.date)return incoming;
 const prior=Date.parse(current.dobSync?.lastConfirmedAt??''),next=Date.parse(incoming.dobSync?.lastConfirmedAt??'');
 if(hasNewerBirthdayCheck(incoming,current)||!hasNewerBirthdayCheck(current,incoming)&&Number.isFinite(prior)&&(!Number.isFinite(next)||next<prior||next===prior&&!current.retained&&incoming.retained))return projectBirthdayPresence({...incoming,date:current.date,birthdays:current.birthdays,upcomingBirthdays:current.upcomingBirthdays,birthdayHistory:current.birthdayHistory,dobSync:current.dobSync} as never,latestBirthdayPresence(current.birthdayPresence,incoming.birthdayPresence)) as T;
 return projectBirthdayPresence(incoming as never,latestBirthdayPresence(current?.birthdayPresence,incoming.birthdayPresence)) as T;
}

/** A late response must not replace a newer reconciled population/evidence pair. */
export function chooseDobCoverage<T extends {dobCoverage?:{populationAsOf:string|null;dobEvidenceAsOf:string|null;dobAttemptAsOf?:string|null}}>(current:T|undefined,incoming:T):T{
 if(!current)return incoming;
 for(const key of ['populationAsOf','dobEvidenceAsOf','dobAttemptAsOf'] as const){
  const prior=Date.parse(current.dobCoverage?.[key]??''),next=Date.parse(incoming.dobCoverage?.[key]??'');
  if(Number.isFinite(prior)&&(!Number.isFinite(next)||next<prior))return current;
 }
 return incoming;
}

type Flight={controller:AbortController;users:Set<object>;promise:Promise<unknown>};
const flights=new Map<string,Flight>();
let cached:{key:string;until:number;value:unknown}|null=null;
subscribeClientSecurity(()=>{cached=null;for(const f of flights.values())f.controller.abort();flights.clear();});
const scopeKey=(scope:string)=>{const s=getClientSecuritySnapshot();return JSON.stringify([s.generation,s.identity,scope,birthdayCalendarDate(new Date().toISOString())])};

/** Coalesce only matching access lifetimes. A departing consumer cannot cancel another reader. */
function read<T>(retained:boolean,scope:string,signal?:AbortSignal,countryOnly=false):Promise<T>{
 const security=getClientSecuritySnapshot();
 if(signal?.aborted)return Promise.reject(new DOMException('Session changed','AbortError'));
 if(security.phase==='SIGNED_OUT'||security.phase==='PAUSED')return Promise.reject(new ClientSecurityChangedError());
 const url='/api/integrations/cloudbeds/guest-intelligence'+(countryOnly?'?view=retained&projection=country-context':retained?'?view=retained':''),key=scopeKey(scope)+url;
 let flight=flights.get(key);
 if(!flight){
  const controller=new AbortController();
  const promise=fetch(url,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(retained?15000:45000)])}).then(async response=>{
   const body=await response.json() as {ok?:boolean};
   if(controller.signal.aborted||!isClientSecurityCurrent(security))throw new ClientSecurityChangedError();
   if(response.status===401||response.status===403){cached=null;rejectCurrentAuthorization(security);throw new SourceAuthorizationError(response.status);}
   if(!response.ok||!body.ok)throw new Error('Guest intelligence unavailable');
   return body;
  });
  flight={controller,users:new Set(),promise};flights.set(key,flight);
  const current=flight;
  void promise.finally(()=>{if(flights.get(key)===current)flights.delete(key)}).catch(()=>{});
 }
 const active=flight,token={};active.users.add(token);
 return new Promise<T>((resolve,reject)=>{
  const abort=()=>{release();reject(signal?.reason??new DOMException('Session changed','AbortError'))};
  const release=()=>{signal?.removeEventListener('abort',abort);active.users.delete(token);if(!active.users.size&&flights.get(key)===active){active.controller.abort();flights.delete(key)}};
  signal?.addEventListener('abort',abort,{once:true});
  active.promise.then(value=>{if(!signal?.aborted&&isClientSecurityCurrent(security))resolve(value as T);else reject(new ClientSecurityChangedError())},reject).finally(release);
 });
}

/** One same-tab Guest Intelligence read shared by the Overview and its bridges. */
export async function loadOverviewGuestIntelligence<T>(scope=''):Promise<T>{
 const key=scopeKey(scope),started=Date.now();
 if(cached?.key===key&&Date.now()<cached.until)return cached.value as T;
 const body=await read<T>(false,scope);
 if(scopeKey(scope)!==key)throw new ClientSecurityChangedError();
 const source=body as {dobSync?:{lastConfirmedAt?:string|null}},confirmed=Date.parse(source.dobSync?.lastConfirmedAt??'');
 // A slow response cannot grant the source another ten minutes of cache life.
 const until=source.dobSync?Number.isFinite(confirmed)?Math.min(started+OVERVIEW_DOB_REFRESH_MS,confirmed+OVERVIEW_DOB_REFRESH_MS):0:started+OVERVIEW_DOB_REFRESH_MS;
 cached={key,until,value:body};return body;
}

export async function loadRetainedOverviewGuests<T>(scope=''):Promise<T>{
 return read<T>(true,scope);
}

/** Guest page reads are owned by one verified access lifetime, never the Overview payload cache. */
export function createGuestIntelligenceSessionReader(scope=''){
 const controller=new AbortController();
 let full:Promise<unknown>|null=null,retained:Promise<unknown>|null=null;
 const load=<T,>(summary:boolean):Promise<T>=>{
  if(controller.signal.aborted)return Promise.reject(new DOMException("Session changed","AbortError"));
  const pending=summary?retained:full;if(pending)return pending as Promise<T>;
  const work=read<T>(summary,scope,controller.signal);
  if(summary)retained=work;else full=work;
  return work.finally(()=>{if(summary&&retained===work)retained=null;if(!summary&&full===work)full=null;}) as Promise<T>;
 };
 return{full:<T,>()=>load<T>(false),retained:<T,>()=>load<T>(true),countries:<T,>()=>read<T>(true,scope,controller.signal,true),dispose:()=>controller.abort()};
}
