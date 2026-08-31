import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsFinance,getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

const checkedInStatus=(value:string)=>{
  const normalized=value.toLowerCase().replaceAll("-","_").replaceAll(" ","_");
  return normalized==="checked_in"||normalized==="in_house"||normalized==="inhouse";
};

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"GUEST_VIEW"))return permissionDenied("GUEST_VIEW");

  const [financeResult,guestResult]=await Promise.allSettled([getCanonicalCloudbedsFinance(),getCanonicalCloudbedsGuests()]);
  const finance=financeResult.status==="fulfilled"?financeResult.value.data:null;
  const guests=guestResult.status==="fulfilled"?guestResult.value.data:null;
  const reservations=new Map<string,{reservationID:string;guestName:string;balance:number;currency:string|null;checkOut:string|null}>();

  for(const guest of guests?.guests??[]){
    if(!checkedInStatus(guest.status)||guest.balance===null||guest.balance<=0||reservations.has(guest.reservationID))continue;
    reservations.set(guest.reservationID,{reservationID:guest.reservationID,guestName:guest.guestName,balance:Math.round((guest.balance+Number.EPSILON)*100)/100,currency:guest.currency,checkOut:guest.checkOut});
  }

  const pendingInHouse=[...reservations.values()].sort((a,b)=>b.balance-a.balance||a.guestName.localeCompare(b.guestName));
  const inHouseOutstanding=Math.round((pendingInHouse.reduce((sum,row)=>sum+row.balance,0)+Number.EPSILON)*100)/100;
  const currency=finance?.financial?.currency||pendingInHouse.find(row=>row.currency)?.currency||guests?.currency||"MXN";
  const expectedRoomRevenue=finance?.revenueReporting.forecastToday.roomRevenue??null;
  const collectedToday=finance?.financial?.collected??null;
  const status=finance&&guests?"LIVE":finance||guests?"PARTIAL":"UNAVAILABLE";

  return Response.json({
    ok:true,
    status,
    date:finance?.date||guests?.date||null,
    asOf:new Date().toISOString(),
    source:"CLOUDBEDS_REPORTING + CLOUDBEDS_ACCOUNTING + CLOUDBEDS_PMS",
    currency,
    expectedRoomRevenue,
    collectedToday,
    accountingStatus:finance?.accounting.status??"UNAVAILABLE",
    inHouseOutstanding:guests?inHouseOutstanding:null,
    pendingInHouseCount:guests?pendingInHouse.length:null,
    pendingInHouse:guests?pendingInHouse:[],
    financeAvailable:Boolean(finance),
    guestBalancesAvailable:Boolean(guests),
  },{status:200,headers:{"cache-control":"no-store"}});
}
