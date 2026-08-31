const API_BASE="https://api.cloudbeds.com/api/v1.2";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";

type JsonRecord=Record<string,unknown>;

export type CloudbedsHistoricalHouseSummary={
  ok:true;
  source:"cloudbeds";
  property:{id:string;name:string};
  date:string;
  asOf:string;
  counts:{
    occupiedUnits:number;
    occupancyPct:number;
    arrivals:number;
    departures:number;
    inHouse:number;
  };
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function numberValue(value:unknown):number|null{if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()!==""&&Number.isFinite(Number(value)))return Number(value);return null}
function firstNumber(row:JsonRecord|null,keys:string[]):number|null{if(!row)return null;for(const key of keys){const value=numberValue(row[key]);if(value!==null)return value}return null}
function firstString(row:JsonRecord|null,keys:string[]):string|null{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim()}return null}

function mexicoCityDate(offsetDays=0){
  const local=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const [year,month,day]=local.split("-").map(Number);
  return new Date(Date.UTC(year,month-1,day+offsetDays)).toISOString().slice(0,10);
}

export function mexicoCityYesterday(){return mexicoCityDate(-1)}

async function getDashboard(date:string){
  const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();
  if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
  const url=new URL(`${API_BASE}/getDashboard`);
  url.searchParams.set("propertyID",PROPERTY_ID);
  url.searchParams.set("date",date);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey}});
    const text=await response.text();
    let payload:unknown=null;
    try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok){
      const root=record(payload);const nested=record(root?.error);
      const message=firstString(root,["message","error","error_description","detail"])||firstString(nested,["message","description","detail"])||`Cloudbeds getDashboard failed (${response.status}).`;
      throw new Error(message);
    }
    return payload;
  }finally{clearTimeout(timer)}
}

export async function getCloudbedsHistoricalHouseSummary(date=mexicoCityYesterday()):Promise<CloudbedsHistoricalHouseSummary>{
  const payload=await getDashboard(date);
  const root=record(payload);
  const data=record(root?.data)??root;
  if(!data)throw new Error("Cloudbeds dashboard returned no usable data.");
  const occupiedUnits=firstNumber(data,["roomsOccupied"]);
  const occupancyPct=firstNumber(data,["percentageOccupied"]);
  if(occupiedUnits===null||occupancyPct===null)throw new Error("Cloudbeds dashboard is missing occupancy data.");
  return{
    ok:true,
    source:"cloudbeds",
    property:{id:PROPERTY_ID,name:PROPERTY_NAME},
    date,
    asOf:new Date().toISOString(),
    counts:{
      occupiedUnits:Math.max(0,Math.round(occupiedUnits)),
      occupancyPct:Math.max(0,Math.round(occupancyPct*100)/100),
      arrivals:Math.max(0,Math.round(firstNumber(data,["arrivals"])??0)),
      departures:Math.max(0,Math.round(firstNumber(data,["departures"])??0)),
      inHouse:Math.max(0,Math.round(firstNumber(data,["inHouse"])??0)),
    },
  };
}
