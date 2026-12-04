import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {formatLateCheckoutMinute,lateCheckoutScope,mexicoCityClock,normalizeLateCheckoutControlState,parseLateCheckoutMinute,type LateCheckoutControlState} from "@/domain/late-checkout";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {createHash} from "node:crypto";
import {listOperationalEvents} from "@/server/binding-store";
import {eventSaveRequestId} from "@/domain/event-save-intent";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {getSharedDocument,commitDepartureControl,sessionUser} from "@/server/house-store";
import {recordLateCheckoutApprovalDecision} from "@/server/late-checkout-approval";

export const runtime="nodejs";
export const dynamic="force-dynamic";

type Action="APPROVE"|"REVERT"|"CONTACT";

async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;

async function postHandler(request:Request){
  const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Late-checkout action body is required."},{status:400});
  const row=body as Record<string,unknown>;
  const date=text(row.date),reservationID=text(row.reservationID),rawAction=text(row.action),note=text(row.note);
  const action:Action|null=rawAction==="APPROVE"||rawAction==="REVERT"||rawAction==="CONTACT"?rawAction:null;
  if(!date||!reservationID||!action)return Response.json({ok:false,error:"date, reservationID and APPROVE, REVERT or CONTACT action are required."},{status:400});
  const permission=action==="CONTACT"?"DEPARTURES_VIEW" as const:"LATE_CHECKOUT_APPROVE" as const;
  if(!await userHasPermissionResolved(user,permission))return permissionDenied(permission);

  const scope=lateCheckoutScope(date);
  const intentHash=createHash('sha256').update(JSON.stringify([user.id,date,reservationID,action,action==='APPROVE'?parseLateCheckoutMinute(row.checkoutTime):null,note])).digest('hex');
  if(row.requestId!==undefined&&!eventSaveRequestId(row.requestId))return Response.json({ok:false,error:'Invalid departure save reference.'},{status:400});
  // Old open pages supplied no operation ID. Their identical commands cannot distinguish
  // a retry from a new contact. Preserve the first and ask for a fresh editor on repetition.
  const legacyID=[intentHash.slice(0,8),intentHash.slice(8,12),'5'+intentHash.slice(13,16),'a'+intentHash.slice(17,20),intentHash.slice(20,32)].join('-');
  const requestId=typeof row.requestId==='string'?row.requestId:legacyID;
  const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
  const actorId=user.id;
  const resultHash=(state:LateCheckoutControlState)=>{
    const record=state[reservationID];
    const fields=action==='CONTACT'?[record?.contactAt,record?.contactBy,record?.contactNote]:
      [record?.checkoutMinute,record?.approvedAt,record?.approvedBy,record?.note];
    return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  };
  const replay=async()=>{
    const [receipt]=await listOperationalEvents({entityType:'DEPARTURE_CONTROL_SAVE',entityId:requestId,limit:1});
    if(!receipt)return null;
    if(receipt.id!==requestId||receipt.propertyId!==propertyId||receipt.payload.intentHash!==intentHash||receipt.payload.actorUserId!==actorId){
      return Response.json({ok:false,error:'This save reference belongs to a different departure action.'},{status:409});
    }
    const state=normalizeLateCheckoutControlState((await getSharedDocument(scope))?.state);
    if(resultHash(state)!==receipt.payload.resultHash)return Response.json({ok:false,alreadySaved:true,
      error:'The original action was saved. The departure record has since changed. Review it before taking a new action.'},{status:409});
    return Response.json({ok:Boolean(row.requestId),action,state,record:state[reservationID]||null,approvalId:receipt.payload.approvalId,
      effect:receipt.payload.effect,alreadySaved:true,...(!row.requestId?{error:'This action was already recorded. Reload to record a new action.'}:{})},
      {status:row.requestId?200:409,headers:{'cache-control':'no-store'}});
  };
  const existing=await replay();
  if(existing)return existing;
  const canonical=await getCanonicalCloudbedsToday();
  const snapshot=canonical.data;
  if(snapshot.date!==date)return Response.json({ok:false,error:`Late-checkout action is for ${date}, but the current Cloudbeds operating date is ${snapshot.date}. Refresh before acting.`},{status:409});
  const departure=snapshot.departures.find(stay=>stay.reservationID===reservationID);
  const current=snapshot.inHouse.find(stay=>stay.reservationID===reservationID&&stay.status.toLowerCase()==="checked_in");
  const stay=current||departure;
  if(!stay)return Response.json({ok:false,error:"This reservation is not a current Cloudbeds departure/in-house stay for the operating date."},{status:404});
  if(action!=="CONTACT"&&!current)return Response.json({ok:false,error:"Late checkout can only be changed while Cloudbeds still shows the guest checked in."},{status:409});

  const nowIso=new Date().toISOString();
  const commit=async(updater:(current:LateCheckoutControlState)=>LateCheckoutControlState, auditAction:string,
    changedKeys:string[],auditNote:string,meta:{approvalId?:string;effect?:string}={})=>{
    for(let attempt=0;attempt<5;attempt++){
      const before=await getSharedDocument(scope);
      const state=updater(normalizeLateCheckoutControlState(before?.state));
      const revision=before?.revision||0;
      try{
        const saved=await commitDepartureControl({scope,before,next:state,actor:user,
          event:{id:requestId,entityId:requestId,entityType:'DEPARTURE_CONTROL_SAVE',propertyId,eventType:auditAction,
            source:'HOUSE_OS',sourceRef:scope,actor:user.displayName,occurredAt:nowIso,payload:{actorUserId:actorId,intentHash,resultHash:resultHash(state),...meta}},
          ledgerEntry:{id:requestId,occurredAt:nowIso,actor:user.displayName,action:auditAction,scope,target:reservationID,changedKeys,
            source:'HOUSE_OS',beforeRevision:revision,afterRevision:revision+1,note:auditNote}});
        if(saved.ok)return Response.json({ok:true,action,...meta,state,record:state[reservationID]||null,
          ...(action==='APPROVE'?{cloudbeds:{reservationID,status:stay.status,checkOut:stay.checkOut||null}}:{})},{headers:{'cache-control':'no-store'}});
      }catch(error){
        const confirmed=await replay();
        if(confirmed)return confirmed;
        throw error;
      }
      const confirmed=await replay();
      if(confirmed)return confirmed;
    }
    return Response.json({ok:false,error:'Departure work changed. Refresh and retry the same save.'},{status:409});
  };

  if(action==="APPROVE"){
    const checkoutMinute=parseLateCheckoutMinute(row.checkoutTime);
    if(checkoutMinute===null)return Response.json({ok:false,error:"A valid approved checkout time in HH:MM format is required."},{status:400});
    const nowClock=mexicoCityClock();
    if(checkoutMinute<=nowClock.minute)return Response.json({ok:false,error:`Approved late checkout must be later than the current CDMX time (${nowClock.time}).`},{status:400});
    const checkoutTime=formatLateCheckoutMinute(checkoutMinute);
    const approvalId=await recordLateCheckoutApprovalDecision({scope,reservationID,guestName:stay.guestName,checkoutTime,approvedAt:nowIso,note:note||undefined},user);
    return commit(state=>{
      const prior=state[reservationID];
      return{...state,[reservationID]:{reservationID,guestName:stay.guestName,checkoutMinute,checkoutTime,approvedBy:user.displayName,approvedAt:nowIso,note:note||undefined,contactAt:prior?.contactAt,contactBy:prior?.contactBy,contactNote:prior?.contactNote}};
    },'LATE_CHECKOUT_APPROVED',["checkoutMinute","checkoutTime","approvedBy","approvedAt","note"],
      `${stay.guestName} · approved until ${checkoutTime}${note?` · ${note}`:""}`,{approvalId,effect:"TURNOVER_HELD_UNTIL_CONFIRMED_DEPARTURE"});
  }

  if(action==="REVERT"){
    return commit(state=>{
      const prior=state[reservationID];if(!prior)return state;
      const next={...state};
      if(prior.contactAt||prior.contactBy||prior.contactNote)next[reservationID]={reservationID,guestName:stay.guestName,contactAt:prior.contactAt,contactBy:prior.contactBy,contactNote:prior.contactNote};
      else delete next[reservationID];
      return next;
    },'LATE_CHECKOUT_REVERTED',["checkoutMinute","checkoutTime","approvedBy","approvedAt","note"],
      `${stay.guestName} · late-checkout override removed; Cloudbeds departure truth remains authoritative.`,{effect:"NORMAL_DEPARTURE_EXPECTATION_RESTORED"});
  }

  const contactNote=note||"Contact attempt recorded";
  return commit(state=>{
    const prior=state[reservationID];
    return{...state,[reservationID]:{reservationID,guestName:stay.guestName,checkoutMinute:prior?.checkoutMinute,checkoutTime:prior?.checkoutTime,approvedBy:prior?.approvedBy,approvedAt:prior?.approvedAt,note:prior?.note,contactAt:nowIso,contactBy:user.displayName,contactNote}};
  },'DEPARTURE_CONTACT',["contactAt","contactBy","contactNote"],`${stay.guestName} · ${contactNote}`);
}

export const POST=withHumanAttribution(postHandler);
