import type {BarSourceState} from "@/domain/bar-source-state";
import type {AccommodationPerformance} from "@/domain/accommodation-performance";

export type FinancialCompleteness="COMPLETE"|"PARTIAL"|"UNAVAILABLE";
export type FinancialSourceStatus="LIVE"|"PARTIAL"|"AUTH_REQUIRED"|"UNAVAILABLE";
export type ParrotFinancialBasis="LIVE_INTRADAY"|"RETAINED_PROVISIONAL"|"CLOSED_DAY_ARCHIVE"|"UNAVAILABLE";

export interface DailyFinancialFact{
  schemaVersion:1;
  property:{id:string;name:string};
  date:string;
  asOf:string;
  currency:string;
  completeness:FinancialCompleteness;
  revenue:{
    roomRevenue:number|null;
    barRevenue:number|null;
    houseRevenue:number|null;
    roomSharePct:number|null;
    barSharePct:number|null;
    cloudbedsReportedTotalRevenue:number|null;
    cloudbedsItemsAndServicesRevenue:number|null;
    cloudbedsAdjustments:number|null;
    combinationRule:string;
  };
  rooms:{occupancyPct:number|null;adr:number|null;revpar:number|null;soldRoomNights?:number|null;availableRoomNights?:number|null};
  accommodation?:AccommodationPerformance;
  bar:{grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null;averageOrder:number|null};
  costs:{
    cogs:null;
    cogsPct:null;
    grossMargin:null;
    grossMarginPct:null;
    status:"DEFERRED";
    reason:string;
  };
  sources:{
    cloudbeds:{status:FinancialSourceStatus;message:string};
    parrot:{status:FinancialSourceStatus;message:string;basis:ParrotFinancialBasis;sourceState?:BarSourceState};
  };
}

type BuildDailyFinancialFactInput={
  property:{id:string;name:string};
  date:string;
  asOf:string;
  currency:string;
  cloudbeds:null|{
    status:FinancialSourceStatus;
    message:string;
    roomRevenue:number|null;
    totalRevenue:number|null;
    itemsAndServicesRevenue:number|null;
    adjustments:number|null;
    occupancyPct:number|null;
    adr:number|null;
    revpar:number|null;
  };
  cloudbedsError?:string|null;
  parrotBasis?:ParrotFinancialBasis;
  parrot:null|{
    status:FinancialSourceStatus;
    basis:Exclude<ParrotFinancialBasis,"UNAVAILABLE">;
    sourceState?:BarSourceState;
    message:string;
    revenue:number;
    grossSales:number;
    discounts:number;
    orders:number;
    itemsSold:number;
    averageOrder:number;
  };
  parrotError?:string|null;
};

const rounded=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const pct=(part:number,total:number)=>total>0?rounded(part/total*100):null;

export function buildDailyFinancialFact(input:BuildDailyFinancialFactInput):DailyFinancialFact{
  const roomRevenue=input.cloudbeds?.roomRevenue??null;
  const barRevenue=input.parrot?.revenue??null;
  const houseRevenue=roomRevenue!==null&&barRevenue!==null?rounded(roomRevenue+barRevenue):null;
  const sourcesComplete=input.cloudbeds?.status==="LIVE"&&input.parrot?.status==="LIVE";
  const completeness:FinancialCompleteness=roomRevenue!==null&&barRevenue!==null&&sourcesComplete?"COMPLETE":roomRevenue!==null||barRevenue!==null?"PARTIAL":"UNAVAILABLE";
  const cloudbedsStatus=input.cloudbeds?.status??"UNAVAILABLE";
  const parrotStatus:FinancialSourceStatus=input.parrot?.status??"UNAVAILABLE";
  return{
    schemaVersion:1,
    property:input.property,
    date:input.date,
    asOf:input.asOf,
    currency:input.currency,
    completeness,
    revenue:{
      roomRevenue,
      barRevenue,
      houseRevenue,
      roomSharePct:houseRevenue!==null&&roomRevenue!==null?pct(roomRevenue,houseRevenue):null,
      barSharePct:houseRevenue!==null&&barRevenue!==null?pct(barRevenue,houseRevenue):null,
      cloudbedsReportedTotalRevenue:input.cloudbeds?.totalRevenue??null,
      cloudbedsItemsAndServicesRevenue:input.cloudbeds?.itemsAndServicesRevenue??null,
      cloudbedsAdjustments:input.cloudbeds?.adjustments??null,
      combinationRule:"House revenue = verified Cloudbeds room revenue + verified Parrot POS revenue. Cloudbeds total/items revenue is shown for reconciliation but is not added again until overlap with Parrot is explicitly mapped, preventing double counting.",
    },
    rooms:{occupancyPct:input.cloudbeds?.occupancyPct??null,adr:input.cloudbeds?.adr??null,revpar:input.cloudbeds?.revpar??null},
    bar:{grossSales:input.parrot?.grossSales??null,discounts:input.parrot?.discounts??null,orders:input.parrot?.orders??null,itemsSold:input.parrot?.itemsSold??null,averageOrder:input.parrot?.averageOrder??null},
    costs:{cogs:null,cogsPct:null,grossMargin:null,grossMarginPct:null,status:"DEFERRED",reason:"COGS is intentionally withheld until trustworthy Parrot inventory movement history exists after the corrected physical inventory baseline."},
    sources:{
      cloudbeds:{status:cloudbedsStatus,message:input.cloudbeds?.message||input.cloudbedsError||"Cloudbeds financial reporting unavailable."},
      parrot:{status:parrotStatus,basis:input.parrot?.basis??input.parrotBasis??"UNAVAILABLE",sourceState:input.parrot?.sourceState,message:input.parrot?.message||input.parrotError||"Parrot POS reporting unavailable."},
    },
  };
}
