import {authorizeDataAccess,revenueStrategyReadPermissions} from '@/server/data-access';
import {hasPermission} from '@/config/access/permissions';
import {getCanonicalCloudbedsFinance,getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const checkedInStatus=(value:string)=>{
  const normalized=value.toLowerCase().replaceAll("-","_").replaceAll(" ","_");
  return normalized==="checked_in"||normalized==="in_house"||normalized==="inhouse";
};

export async function GET(){
  const auth=await authorizeDataAccess(['GUEST_BALANCE_VIEW','FRONT_DESK_VIEW']);if('response' in auth)return auth.response;
  const financeAllowed=revenueStrategyReadPermissions.some(p=>hasPermission(auth.profile,p));
  const [financeResult,guestResult]=await Promise.allSettled([financeAllowed?getCanonicalCloudbedsFinance():Promise.resolve(null),getCanonicalCloudbedsGuests()]);
  const finance=financeResult.status==="fulfilled"?financeResult.value?.data??null:null;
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
  const status=guests&&(!financeAllowed||finance)?"LIVE":finance||guests?"PARTIAL":"UNAVAILABLE";

  return Response.json({
    ok:Boolean(guests),
    status,
    date:finance?.date||guests?.date||null,
    asOf:new Date().toISOString(),
    source:"CLOUDBEDS_REPORTING + CLOUDBEDS_ACCOUNTING + CLOUDBEDS_PMS",
    currency,
    expectedRoomRevenue,
    collectedToday,
    accountingStatus:financeAllowed?finance?.accounting.status??"UNAVAILABLE":"NOT_AUTHORIZED",
    inHouseOutstanding:guests?inHouseOutstanding:null,
    pendingInHouseCount:guests?pendingInHouse.length:null,
    pendingInHouse:guests?pendingInHouse:[],
    financeAvailable:Boolean(finance),
    guestBalancesAvailable:Boolean(guests),
  },{status:guests?200:503,headers:{"cache-control":"no-store"}});
}
