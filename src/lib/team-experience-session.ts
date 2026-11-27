import {readExperienceSamples,type ExperienceDevice,type ExperienceNetwork,type ExperienceSample} from './team-experience';
export const TEAM_EXPERIENCE_KEY='houseos:team-experience:v1',TEAM_EXPERIENCE_TTL_MS=30*60*1000;
type LocalStore=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Envelope={salt:string;guard:string;expiresAt:number;device:ExperienceDevice;network:ExperienceNetwork;samples:ExperienceSample[]};
/** Salted context guard is local only, never part of exported diagnostics or authority.
 * Raw account/property/permission values are not retained. No cookie/token is read. */
export async function bindTeamExperienceSession(storage:LocalStore,verifiedContext:string,now=Date.now(),cryptoApi:Crypto=crypto):Promise<{salt:string;guard:string;expiresAt:number;previous?:Envelope}|null>{
 try{
  const raw=storage.getItem(TEAM_EXPERIENCE_KEY);let previous:Envelope|undefined;
  if(raw&&raw.length<=50_000){const candidate=JSON.parse(raw);if(candidate&&Object.keys(candidate).sort().join(',')==='device,expiresAt,guard,network,salt,samples'&&/^[a-f0-9]{32}$/.test(candidate.salt)&&/^[a-f0-9]{64}$/.test(candidate.guard)&&Number.isFinite(candidate.expiresAt)&&candidate.expiresAt>now&&candidate.expiresAt<=now+TEAM_EXPERIENCE_TTL_MS&&['UNKNOWN','DECLARED_PHONE','SYNTHETIC_MOBILE'].includes(candidate.device)&&['UNKNOWN','DECLARED_HOUSE_WIFI'].includes(candidate.network)&&readExperienceSamples(candidate.samples))previous=candidate;}
  const salt=previous?.salt||Array.from(cryptoApi.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const guard=Array.from(new Uint8Array(await cryptoApi.subtle.digest('SHA-256',new TextEncoder().encode(salt+'|'+verifiedContext))),n=>n.toString(16).padStart(2,'0')).join('');
  if(previous?.guard!==guard){storage.removeItem(TEAM_EXPERIENCE_KEY);previous=undefined;}
  return {salt,guard,expiresAt:previous?.expiresAt||now+TEAM_EXPERIENCE_TTL_MS,previous};
 }catch{try{storage.removeItem(TEAM_EXPERIENCE_KEY)}catch{}return null;}
}
export function saveTeamExperienceSession(storage:LocalStore,binding:{salt:string;guard:string;expiresAt:number},value:{device:ExperienceDevice;network:ExperienceNetwork;samples:ExperienceSample[]},now=Date.now()){
 try{if(binding.expiresAt<=now||!readExperienceSamples(value.samples)){storage.removeItem(TEAM_EXPERIENCE_KEY);return false;}storage.setItem(TEAM_EXPERIENCE_KEY,JSON.stringify({salt:binding.salt,guard:binding.guard,expiresAt:binding.expiresAt,device:value.device,network:value.network,samples:value.samples}));return true;}catch{return false;}
}
