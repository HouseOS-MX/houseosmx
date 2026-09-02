export type AlcoholCostSourceStatus="CURRENT"|"STALE"|"UNAVAILABLE";

export interface AlcoholEconomicsSegment{
 sales:number;
 units:number;
 matchedSales:number;
 matchedUnits:number;
 estimatedCost:number|null;
 estimatedGrossProfit:number|null;
 grossMarginPct:number|null;
 costCoveragePct:number|null;
}

export interface AlcoholEconomics{
 alcohol:AlcoholEconomicsSegment;
 beer:AlcoholEconomicsSegment;
 classifiedProducts:number;
 matchedProducts:number;
 unmatchedItems:Array<{name:string;category:string|null;quantity:number;revenue:number}>;
 costBasis:string;
 costSource:{status:AlcoholCostSourceStatus;asOf:string|null;message:string};
}

type Raw=Record<string,unknown>;
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const text=(row:Raw,key:string)=>typeof row[key]==="string"?String(row[key]).trim():"";
const num=(row:Raw,key:string)=>{const value=row[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return 0};
const normalize=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const pieceUnits=new Set(["piece","pieces","unit","units","each","pieza","piezas","unidad","unidades"]);
const beerWords=["beer","cerveza","cervezas","chela","chelas","lager","ale","ipa","stout","porter","pilsner","pilsener"];
const alcoholWords=["alcohol","alcoholic","destilado","destilados","spirit","spirits","tequila","mezcal","whisky","whiskey","vodka","gin","ron","rum","brandy","cognac","licor","licores","liqueur","liqueurs","vino","vinos","wine","wines","champagne","prosecco","coctel","cocteles","cocktail","cocktails","shot","shots","carajillo","spritz","michelada","micheladas","clericot","sangria","hard seltzer"];

function hasWord(haystack:string,words:string[]){return words.some(word=>haystack===word||haystack.startsWith(`${word} `)||haystack.endsWith(` ${word}`)||haystack.includes(` ${word} `));}
function kindFor(item:Raw):"BEER"|"ALCOHOL"|null{
 const haystack=normalize([text(item,"categoryName"),text(item,"productType"),text(item,"itemName")].filter(Boolean).join(" "));
 if(hasWord(haystack,beerWords))return"BEER";
 if(hasWord(haystack,alcoholWords))return"ALCOHOL";
 return null;
}

function preferredPrice(supply:Raw){
 for(const key of ["lastPrice","priceWithTaxes","price"]){const value=num(supply,key);if(value>0)return value}
 return null;
}

function directUnitCost(supply:Raw){
 const price=preferredPrice(supply);if(price===null)return null;
 const recipeUnit=normalize(text(supply,"recipeUnit"));
 const presentationUnit=normalize(text(supply,"presentationUnit"));
 const multiplier=num(supply,"presentationToRecipeMultiplier");
 if(pieceUnits.has(recipeUnit))return round(price/(multiplier>0?multiplier:1));
 if(pieceUnits.has(presentationUnit)&&(!multiplier||multiplier===1))return round(price);
 return null;
}

function uniqueSupplies(rows:Raw[]){
 const byKey=new Map<string,Raw>();
 for(const row of rows){const key=text(row,"uuid")||`${normalize(text(row,"name"))}|${normalize(text(row,"sku"))}`;if(!byKey.has(key))byKey.set(key,row)}
 return [...byKey.values()];
}

function supplyForItem(item:Raw,supplies:Raw[]){
 const itemName=normalize(text(item,"itemName")),itemSku=normalize(text(item,"sku"));
 const candidates=uniqueSupplies(supplies).filter(supply=>{
  const supplyName=normalize(text(supply,"name")),supplySku=normalize(text(supply,"sku"));
  return Boolean(itemName&&supplyName&&itemName===supplyName)||Boolean(itemSku&&supplySku&&itemSku===supplySku);
 }).map(supply=>({supply,cost:directUnitCost(supply)})).filter(row=>row.cost!==null) as Array<{supply:Raw;cost:number}>;
 if(candidates.length!==1)return null;
 return candidates[0];
}

function emptySegment(){return{sales:0,units:0,matchedSales:0,matchedUnits:0,estimatedCost:0,estimatedGrossProfit:0,grossMarginPct:null,costCoveragePct:null} satisfies AlcoholEconomicsSegment}
function finalize(segment:AlcoholEconomicsSegment){
 const hasSales=segment.sales>0,hasMatched=segment.matchedSales>0;
 return{
  ...segment,
  sales:round(segment.sales),units:round(segment.units),matchedSales:round(segment.matchedSales),matchedUnits:round(segment.matchedUnits),
  estimatedCost:hasMatched?round(segment.estimatedCost||0):hasSales?null:0,
  estimatedGrossProfit:hasMatched?round(segment.matchedSales-(segment.estimatedCost||0)):hasSales?null:0,
  grossMarginPct:hasMatched?round((segment.matchedSales-(segment.estimatedCost||0))/segment.matchedSales*100):null,
  costCoveragePct:hasSales?round(segment.matchedSales/segment.sales*100):null,
 } satisfies AlcoholEconomicsSegment;
}

export function calculateAlcoholEconomics(input:{items:Raw[];supplies?:Raw[];costSource?:{status:AlcoholCostSourceStatus;asOf:string|null;message:string}}):AlcoholEconomics{
 const supplies=input.supplies||[],alcohol=emptySegment(),beer=emptySegment(),classified=new Set<string>(),matched=new Set<string>(),unmatched=new Map<string,{name:string;category:string|null;quantity:number;revenue:number}>();
 for(const item of input.items){
  const kind=kindFor(item);if(!kind)continue;
  const quantity=num(item,"quantity"),revenue=num(item,"total"),name=text(item,"itemName")||"Unnamed alcohol item",category=text(item,"categoryName")||null,key=text(item,"productUuid")||text(item,"sku")||normalize(name);
  classified.add(key);alcohol.sales+=revenue;alcohol.units+=quantity;if(kind==="BEER"){beer.sales+=revenue;beer.units+=quantity}
  const match=supplyForItem(item,supplies);
  if(match){const cost=quantity*match.cost;matched.add(key);alcohol.matchedSales+=revenue;alcohol.matchedUnits+=quantity;alcohol.estimatedCost=(alcohol.estimatedCost||0)+cost;if(kind==="BEER"){beer.matchedSales+=revenue;beer.matchedUnits+=quantity;beer.estimatedCost=(beer.estimatedCost||0)+cost}}
  else{const current=unmatched.get(key)||{name,category,quantity:0,revenue:0};current.quantity+=quantity;current.revenue+=revenue;unmatched.set(key,current)}
 }
 const costSource=input.costSource||{status:supplies.length?"CURRENT":"UNAVAILABLE",asOf:null,message:supplies.length?"Parrot supplies loaded.":"Parrot supply cost data unavailable."};
 return{alcohol:finalize(alcohol),beer:finalize(beer),classifiedProducts:classified.size,matchedProducts:matched.size,unmatchedItems:[...unmatched.values()].map(row=>({...row,quantity:round(row.quantity),revenue:round(row.revenue)})).sort((a,b)=>b.revenue-a.revenue).slice(0,8),costBasis:"Estimated direct alcohol COGS uses Parrot supply lastPrice when available, otherwise priceWithTaxes, otherwise price. House OS only costs direct piece/unit matches; cocktails, shots or ambiguous matches are excluded rather than guessed.",costSource};
}
