import {apapachoHostelworldSource} from "@/config/reputation/apapacho";
import {appendAutomatedHostelworldSnapshot,mexicoCityDate} from "@/server/hostelworld-reputation";

const TIMEOUT_MS=8_000,MAX_ATTEMPTS=2;
const RETRYABLE_STATUS=new Set([408,429,500,502,503,504]);

export type HostelworldDirectObservation={rating:number;reviewCount:number;observedAt:string;retrievedAt:string;sourceUrl:string;hostelworldPropertyId:string};

const types=(value:unknown)=>Array.isArray(value)?value.map(String):[String(value??"")];
const objects=(value:unknown):Record<string,unknown>[]=>{
  if(!value||typeof value!=="object")return[];
  if(Array.isArray(value))return value.flatMap(objects);
  const row=value as Record<string,unknown>;
  return[row,...Object.values(row).flatMap(objects)];
};

export function parseHostelworldListing(html:string,retrievedAt:string):HostelworldDirectObservation{
  const scripts=[...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(match=>match[1].trim());
  let lodging:Record<string,unknown>|undefined;
  for(const script of scripts){
    let json:unknown;try{json=JSON.parse(script)}catch{continue}
    lodging=objects(json).find(row=>types(row["@type"]).includes("LodgingBusiness")&&String(row.name??"").trim()===apapachoHostelworldSource.propertyName&&String(row.url??row["@id"]??"").includes(`/p/${apapachoHostelworldSource.hostelworldPropertyId}/`));
    if(lodging)break;
  }
  if(!lodging)throw new Error("The Hostelworld listing did not contain the expected Apapacho LodgingBusiness evidence.");
  const aggregate=lodging.aggregateRating;if(!aggregate||typeof aggregate!=="object"||Array.isArray(aggregate))throw new Error("The Hostelworld listing did not contain an aggregate rating.");
  const rating=Number((aggregate as Record<string,unknown>).ratingValue),reviewCount=Number((aggregate as Record<string,unknown>).reviewCount),scale=Number((aggregate as Record<string,unknown>).bestRating);
  if(!Number.isFinite(rating)||rating<=0||rating>10||scale!==10)throw new Error("The Hostelworld rating could not be verified on its 10-point scale.");
  if(!Number.isInteger(reviewCount)||reviewCount<=0)throw new Error("The Hostelworld review count could not be verified.");
  const observedAt=new Date(retrievedAt).toISOString();
  return{rating,reviewCount,observedAt,retrievedAt:observedAt,sourceUrl:apapachoHostelworldSource.sourceUrl,hostelworldPropertyId:apapachoHostelworldSource.hostelworldPropertyId};
}

type FetchLike=typeof fetch;
export async function fetchHostelworldObservation(options:{fetchImpl?:FetchLike;now?:Date;sleep?:(milliseconds:number)=>Promise<void>}={}):Promise<HostelworldDirectObservation>{
  const fetchImpl=options.fetchImpl??fetch,sleep=options.sleep??(milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds)));
  let last:unknown;
  for(let attempt=1;attempt<=MAX_ATTEMPTS;attempt++){
    try{
      const response=await fetchImpl(apapachoHostelworldSource.sourceUrl,{headers:{accept:"text/html,application/xhtml+xml","user-agent":"HouseOS-ReputationMonitor/1.0 (+https://houseosmx.vercel.app)"},cache:"no-store",signal:AbortSignal.timeout(TIMEOUT_MS)});
      if(!response.ok){const error=new Error(`Hostelworld returned HTTP ${response.status}.`);last=error;if(!RETRYABLE_STATUS.has(response.status)||attempt===MAX_ATTEMPTS)throw error}
      else return parseHostelworldListing(await response.text(),(options.now??new Date()).toISOString());
    }catch(error){last=error;if(attempt===MAX_ATTEMPTS)break}
    await sleep(250*attempt);
  }
  throw last instanceof Error?last:new Error("Hostelworld could not be reached.");
}

export const isHostelworldWeeklyObservationDay=(instant=new Date())=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"short"}).format(instant)==="Mon";

export async function syncHostelworldReputation(options:{fetchImpl?:FetchLike;now?:Date;sleep?:(milliseconds:number)=>Promise<void>}={}){
  const now=options.now??new Date();
  try{
    const observation=await fetchHostelworldObservation({...options,now});
    const result=await appendAutomatedHostelworldSnapshot({propertyId:apapachoHostelworldSource.propertyId,rating:observation.rating,reviewCount:observation.reviewCount,observedDate:mexicoCityDate(now),sourceUrl:observation.sourceUrl,provenanceNote:`Direct weekly retrieval from Hostelworld property ${observation.hostelworldPropertyId}.`},{observedAt:observation.observedAt,retrievedAt:observation.retrievedAt});
    return result.ok?{ok:true as const,status:"CREATED" as const,snapshot:result.snapshot}:{ok:true as const,status:"ALREADY_OBSERVED" as const,record:result.current};
  }catch(error){
    const message=error instanceof Error?error.message:"Hostelworld reputation retrieval failed.";
    console.error("[hostelworld-reputation-sync]",JSON.stringify({propertyId:apapachoHostelworldSource.propertyId,sourceUrl:apapachoHostelworldSource.sourceUrl,error:message}));
    return{ok:false as const,status:"FAILED" as const,error:message};
  }
}
