import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const COOKIE="houseos_session";
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const MAX_SNAPSHOT_BYTES=350_000;
const scopeFor=(date:string)=>`daily-house-brief:${date}`;

type BriefData={today:unknown|null;turnover:unknown|null;guests:unknown|null};
type DailyBriefSnapshot={version:1;date:string;generatedAt:string;refreshedAt:string;data:BriefData};

function snapshot(value:unknown,date:string):DailyBriefSnapshot|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<DailyBriefSnapshot>;
 if(row.version!==1||row.date!==date||typeof row.generatedAt!=="string"||typeof row.refreshedAt!=="string")return null;
 if(!row.data||typeof row.data!=="object"||Array.isArray(row.data))return null;
 const data=row.data as Partial<BriefData>;
 return{version:1,date,generatedAt:row.generatedAt,refreshedAt:row.refreshedAt,data:{today:data.today??null,turnover:data.turnover??null,guests:data.guests??null}};
}

async function authorizedUser(){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return{user:null,response:Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}})};
 if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return{user:null,response:permissionDenied("GUEST_VIEW")};
 return{user,response:null};
}

export async function GET(request:Request){
 const access=await authorizedUser();if(access.response)return access.response;
 const date=new URL(request.url).searchParams.get("date")||"";
 if(!DATE.test(date))return Response.json({ok:false,error:"A valid operating date is required."},{status:400,headers:{"cache-control":"no-store"}});
 const document=await getSharedDocument(scopeFor(date));
 return Response.json({ok:true,snapshot:snapshot(document?.state,date)},{headers:{"cache-control":"no-store"}});
}

export async function PUT(request:Request){
 const access=await authorizedUser();if(access.response||!access.user)return access.response!;
 let body:unknown;try{body=await request.json()}catch{return Response.json({ok:false,error:"Invalid JSON body."},{status:400,headers:{"cache-control":"no-store"}})}
 if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Invalid Daily Brief snapshot."},{status:400,headers:{"cache-control":"no-store"}});
 const input=body as {date?:unknown;data?:unknown};
 const date=typeof input.date==="string"?input.date:"";
 if(!DATE.test(date))return Response.json({ok:false,error:"A valid operating date is required."},{status:400,headers:{"cache-control":"no-store"}});
 if(!input.data||typeof input.data!=="object"||Array.isArray(input.data))return Response.json({ok:false,error:"Daily Brief data is required."},{status:400,headers:{"cache-control":"no-store"}});
 const data=input.data as Partial<BriefData>;
 const compact:BriefData={today:data.today??null,turnover:data.turnover??null,guests:data.guests??null};
 if(!compact.today&&!compact.turnover&&!compact.guests)return Response.json({ok:false,error:"At least one verified Daily Brief source is required."},{status:400,headers:{"cache-control":"no-store"}});
 if(Buffer.byteLength(JSON.stringify(compact),"utf8")>MAX_SNAPSHOT_BYTES)return Response.json({ok:false,error:"Daily Brief snapshot is unexpectedly large."},{status:413,headers:{"cache-control":"no-store"}});

 const scope=scopeFor(date),now=new Date().toISOString();
 for(let attempt=0;attempt<3;attempt++){
  const current=await getSharedDocument(scope),prior=snapshot(current?.state,date);
  const next:DailyBriefSnapshot={version:1,date,generatedAt:prior?.generatedAt||now,refreshedAt:now,data:compact};
  const saved=await saveSharedDocument(scope,next,current?.revision||0,"SYSTEM · Daily House Brief");
  if(saved.ok)return Response.json({ok:true,snapshot:next},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({ok:false,error:"Daily Brief snapshot changed while refreshing. Try again."},{status:409,headers:{"cache-control":"no-store"}});
}
