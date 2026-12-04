import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {formatLateCheckoutMinute,lateCheckoutScope,mexicoCityClock,normalizeLateCheckoutControlState,parseLateCheckoutMinute,type LateCheckoutControlState} from "@/domain/late-checkout";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {appendAuditLedger} from "@/server/audit-ledger";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {recordLateCheckoutApprovalDecision} from "@/server/late-checkout-approval";

export const runtime="nodejs";
export const dynamic="force-dynamic";

type Action="APPROVE"|"REVERT"|"CONTACT";

async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;

async function saveControlState(scope:string,updatedBy:string,updater:(current:LateCheckoutControlState)=>LateCheckoutControlState){
  for(let attempt=0;attempt<5;attempt++){
    const doc=await getSharedDocument(scope);const current=normalizeLateCheckoutControlState(doc?.state);const next=updater(current);
    const saved=await saveSharedDocument(scope,next,doc?.revision||0,updatedBy);
    if(saved.ok)return{state:next,beforeRevision:doc?.revision||0,afterRevision:saved.document.revision};
  }
  throw new Error("Late-checkout state changed on another device. Try again.");
}

async function postHandler(request:Request){
  const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Late-checkout action body is required."},{status:400});
  const row=body as Record<string,unknown>;
  const date=text(row.date),reservationID=text(row.reservationID),rawAction=text(row.action),note=text(row.note);
  const action:Action|null=rawAction==="APPROVE"||rawAction==="REVERT"||rawAction==="CONTACT"?rawAction:null;
  if(!date||!reservationID||!action)return Response.json({ok:false,error:"date, reservationID and APPROVE, REVERT or CONTACT action are required."},{status:400});
  const permission=action==="CONTACT"?"DEPARTURES_VIEW" as const:"LATE_CHECKOUT_APPROVE" as const;
  if(!await userHasPermissionResolved(user,permission))return permissionDenied(permission);

  const canonical=await getCanonicalCloudbedsToday();
  const snapshot=canonical.data;
  if(snapshot.date!==date)return Response.json({ok:false,error:`Late-checkout action is for ${date}, but the current Cloudbeds operating date is ${snapshot.date}. Refresh before acting.`},{status:409});
  const departure=snapshot.departures.find(stay=>stay.reservationID===reservationID);
  const current=snapshot.inHouse.find(stay=>stay.reservationID===reservationID&&stay.status.toLowerCase()==="checked_in");
  const stay=current||departure;
  if(!stay)return Response.json({ok:false,error:"This reservation is not a current Cloudbeds departure/in-house stay for the operating date."},{status:404});
  if(action!=="CONTACT"&&!current)return Response.json({ok:false,error:"Late checkout can only be changed while Cloudbeds still shows the guest checked in."},{status:409});

  const scope=lateCheckoutScope(date),nowIso=new Date().toISOString();

  if(action==="APPROVE"){
    const checkoutMinute=parseLateCheckoutMinute(row.checkoutTime);
    if(checkoutMinute===null)return Response.json({ok:false,error:"A valid approved checkout time in HH:MM format is required."},{status:400});
    const nowClock=mexicoCityClock();
    if(checkoutMinute<=nowClock.minute)return Response.json({ok:false,error:`Approved late checkout must be later than the current CDMX time (${nowClock.time}).`},{status:400});
    const checkoutTime=formatLateCheckoutMinute(checkoutMinute);
    const approvalId=await recordLateCheckoutApprovalDecision({scope,reservationID,guestName:stay.guestName,checkoutTime,approvedAt:nowIso,note:note||undefined},user);
    const saved=await saveControlState(scope,user.displayName,state=>{
      const prior=state[reservationID];
      return{...state,[reservationID]:{reservationID,guestName:stay.guestName,checkoutMinute,checkoutTime,approvedBy:user.displayName,approvedAt:nowIso,note:note||undefined,contactAt:prior?.contactAt,contactBy:prior?.contactBy,contactNote:prior?.contactNote}};
    });
    await appendAuditLedger({actor:user.displayName,action:"LATE_CHECKOUT_APPROVED",scope,target:reservationID,changedKeys:["checkoutMinute","checkoutTime","approvedBy","approvedAt","note"],source:"HOUSE_OS",beforeRevision:saved.beforeRevision,afterRevision:saved.afterRevision,note:`${stay.guestName} · approved until ${checkoutTime}${note?` · ${note}`:""}`});
    return Response.json({ok:true,action,approvalId,state:saved.state,record:saved.state[reservationID],cloudbeds:{reservationID,status:current?.status||departure?.status||null,checkOut:current?.checkOut||departure?.checkOut||null},effect:"TURNOVER_HELD_UNTIL_CONFIRMED_DEPARTURE"},{headers:{"cache-control":"no-store"}});
  }

  if(action==="REVERT"){
    const saved=await saveControlState(scope,user.displayName,state=>{
      const prior=state[reservationID];if(!prior)return state;
      const next={...state};
      if(prior.contactAt||prior.contactBy||prior.contactNote)next[reservationID]={reservationID,guestName:stay.guestName,contactAt:prior.contactAt,contactBy:prior.contactBy,contactNote:prior.contactNote};
      else delete next[reservationID];
      return next;
    });
    await appendAuditLedger({actor:user.displayName,action:"LATE_CHECKOUT_REVERTED",scope,target:reservationID,changedKeys:["checkoutMinute","checkoutTime","approvedBy","approvedAt","note"],source:"HOUSE_OS",beforeRevision:saved.beforeRevision,afterRevision:saved.afterRevision,note:`${stay.guestName} · late-checkout override removed; Cloudbeds departure truth remains authoritative.`});
    return Response.json({ok:true,action,state:saved.state,record:saved.state[reservationID]||null,effect:"NORMAL_DEPARTURE_EXPECTATION_RESTORED"},{headers:{"cache-control":"no-store"}});
  }

  const contactNote=note||"Contact attempt recorded";
  const saved=await saveControlState(scope,user.displayName,state=>{
    const prior=state[reservationID];
    return{...state,[reservationID]:{reservationID,guestName:stay.guestName,checkoutMinute:prior?.checkoutMinute,checkoutTime:prior?.checkoutTime,approvedBy:prior?.approvedBy,approvedAt:prior?.approvedAt,note:prior?.note,contactAt:nowIso,contactBy:user.displayName,contactNote}};
  });
  await appendAuditLedger({actor:user.displayName,action:"DEPARTURE_CONTACT",scope,target:reservationID,changedKeys:["contactAt","contactBy","contactNote"],source:"HOUSE_OS",beforeRevision:saved.beforeRevision,afterRevision:saved.afterRevision,note:`${stay.guestName} · ${contactNote}`});
  return Response.json({ok:true,action,state:saved.state,record:saved.state[reservationID]},{headers:{"cache-control":"no-store"}});
}

export const POST=withHumanAttribution(postHandler);
