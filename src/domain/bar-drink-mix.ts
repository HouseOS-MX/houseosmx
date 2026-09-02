export type BarHourlyDrinkMix={hour:string;beer:number;other:number};

type InventoryLike={name?:unknown;category?:unknown};
type SoldLineLike={name:string;category:string|null;quantity:number;createdAt:string|null};

const normalize=(value:string|null|undefined)=>value?.trim().toLocaleLowerCase("es-MX")||"";
const safeNumber=(value:number)=>Number.isFinite(value)&&value>0?value:0;

const FALLBACK_BEER_MARKERS=[
  "cerveza","beer","lager","corona","indio","victoria","bohemia","cuvana","michelada",
];

export function beerNamesFromInventoryState(value:unknown){
  if(!value||typeof value!=="object"||Array.isArray(value))return[] as string[];
  const items=(value as {items?:unknown}).items;
  if(!Array.isArray(items))return[] as string[];
  const names:string[]=[];
  for(const raw of items){
    if(!raw||typeof raw!=="object"||Array.isArray(raw))continue;
    const item=raw as InventoryLike;
    const name=typeof item.name==="string"?item.name.trim():"";
    const category=typeof item.category==="string"?normalize(item.category):"";
    if(name&&(category.includes("cerveza")||category==="beer"||category.startsWith("beer ")))names.push(name);
  }
  return [...new Set(names)];
}

export function isBeerSoldItem(name:string,category:string|null,inventoryBeerNames:string[]=[]){
  const normalizedName=normalize(name),normalizedCategory=normalize(category);
  const inventoryNames=new Set(inventoryBeerNames.map(normalize));
  if(inventoryNames.has(normalizedName))return true;
  if(normalizedCategory.includes("cerveza")||normalizedCategory==="beer"||normalizedCategory.startsWith("beer "))return true;
  // Parrot currently groups some POS products under a mixed “Beer-wine” category,
  // so that category alone is deliberately not sufficient evidence that an item is beer.
  return FALLBACK_BEER_MARKERS.some(marker=>normalizedName.includes(marker));
}

export function mexicoCityHour(value:string|null){
  if(!value)return null;
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return null;
  const hour=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hour12:false}).format(date);
  return `${hour.padStart(2,"0")}:00`;
}

export function hourlyBeerOther(lines:SoldLineLike[],inventoryBeerNames:string[]=[]):BarHourlyDrinkMix[]{
  const buckets=new Map<string,BarHourlyDrinkMix>();
  for(const line of lines){
    const hour=mexicoCityHour(line.createdAt),quantity=safeNumber(line.quantity);
    if(!hour||quantity<=0)continue;
    const bucket=buckets.get(hour)||{hour,beer:0,other:0};
    if(isBeerSoldItem(line.name,line.category,inventoryBeerNames))bucket.beer+=quantity;
    else bucket.other+=quantity;
    buckets.set(hour,bucket);
  }
  return [...buckets.values()].map(row=>({...row,beer:Math.round((row.beer+Number.EPSILON)*100)/100,other:Math.round((row.other+Number.EPSILON)*100)/100})).sort((a,b)=>a.hour.localeCompare(b.hour));
}

export function peakDrinkHour(rows:BarHourlyDrinkMix[]){
  if(!rows.length)return null;
  return rows.reduce((peak,row)=>row.beer+row.other>peak.beer+peak.other?row:peak,rows[0]);
}
