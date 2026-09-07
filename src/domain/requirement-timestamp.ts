const zone="America/Mexico_City";
const parts=(date:Date)=>Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(date).map(p=>[p.type,p.value]));
function validDate(date:string){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;}
export function legacySourceInstant(sourceRef:string){
 // These identifiers were minted with Date.now() by House OS. Never interpret
 // arbitrary reservation IDs as timestamps or anchor retries to today's date.
 const epoch=/^(?:GI-|HO-|EX-GUEST-gi-)(\d{13})$/i.exec(sourceRef)?.[1];
 return epoch?new Date(Number(epoch)).toISOString():undefined;
}
export function requirementTimestamp(value:string|undefined,anchor?:string):string{
 const clean=value?.trim()||"";
 if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(clean)&&Number(clean.slice(11,13))<24&&validDate(clean.slice(0,10))&&Number.isFinite(Date.parse(clean)))return clean;
 const anchorInstant=anchor&&/^\d{4}-\d{2}-\d{2}T/.test(anchor)&&Number.isFinite(Date.parse(anchor))?new Date(anchor):null;
 const p=anchorInstant?parts(anchorInstant):null;
 let date=p?`${p.year}-${p.month}-${p.day}`:anchor&&validDate(anchor)?anchor:undefined;
 let clock=clean;
 const local=/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}(?::\d{2})?))?$/.exec(clean);
 if(local){date=local[1];clock=local[2]||"00:00";}
 if(!clock&&anchorInstant)return anchorInstant.toISOString();
 if(!clock&&date)clock="00:00";
 const match=/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(clock);
 if(!date||!validDate(date)||!match)throw new Error("Requirement source time needs a valid original date and time; reconciliation is incomplete.");
 let hour=Number(match[1]);const minute=Number(match[2]),second=Number(match[3]||0),period=match[4]?.toUpperCase();
 if(minute>59||second>59||hour>(period?12:23)||(period&&hour<1))throw new Error("Requirement source time is invalid; reconciliation is incomplete.");
 if(period)hour=hour%12+(period==="PM"?12:0);
 const [y,m,d]=date.split("-").map(Number),wall=Date.UTC(y,m-1,d,hour,minute,second);
 let instant=wall;
 for(let i=0;i<4;i++){const q=parts(new Date(instant));const shown=Date.UTC(Number(q.year),Number(q.month)-1,Number(q.day),Number(q.hour),Number(q.minute),Number(q.second));const delta=wall-shown;if(!delta)return new Date(instant).toISOString();instant+=delta;}
 throw new Error("Requirement source time does not exist in the property timezone; reconciliation is incomplete.");
}
