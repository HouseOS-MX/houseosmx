export const OVERVIEW_DOB_REFRESH_MS=10*60*1000;

let inFlight:Promise<unknown>|null=null;
let cached:{at:number;value:unknown}|null=null;

/** One same-tab Guest Intelligence read shared by the Overview and its bridges. */
export async function loadOverviewGuestIntelligence<T>():Promise<T>{
 if(cached&&Date.now()-cached.at<OVERVIEW_DOB_REFRESH_MS)return cached.value as T;
 if(inFlight)return inFlight as Promise<T>;
 const request=fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async response=>{const body=await response.json() as {ok?:boolean};if(!response.ok||!body.ok)throw new Error("Guest intelligence unavailable");cached={at:Date.now(),value:body};return body;});
 inFlight=request;try{return await request as T}finally{if(inFlight===request)inFlight=null}
}
