// Display pagination only. Never changes country order, counts, receipts or history.
export function leaderboardLayout(width,height){
 const columns=width>=960?4:3,cell=width<700?88:64,rows=Math.max(1,Math.min(8,Math.floor(Math.max(0,height)/cell)));
 return {columns,rows,size:columns*rows};
}
export function stableCountryOrder(previous,desired){
 const eligible=new Set(desired);return [...new Set([...previous.filter(code=>eligible.has(code)),...desired])];
}
export function countryPage(countries,index,size){
 const count=Math.max(1,Math.floor(size)||1),pages=Math.max(1,Math.ceil(countries.length/count));
 const page=Math.max(0,Math.min(pages-1,Math.floor(index)||0));
 return {index:page,pages,previous:page>0,next:page<pages-1,rows:countries.slice(page*count,(page+1)*count)};
}

// Preserve truthful feedback when a read refresh retains an unconfirmed action.
export function saveNotice(view,lastError=''){
 const rememberedError=view.pending?(view.error||lastError):'';
 const text=view.busy?`Saving this action; ${view.queue?.length||1} pending. Totals remain last confirmed until each receipt.`:view.error||(view.pending?(rememberedError||'Not saved / retry required. Totals remain last confirmed.'):view.snapshot?'Ready · shared totals confirmed by House OS.':'Shared game unavailable. Recording is paused.');
 return {rememberedError,text,error:view.status==='not-saved'||view.status==='unavailable'};
}

// Retained house choices may have zero drinks; only game participants are ranked.
export function availableCountryCodes(rankings,inHouse,pins,retained){
 return [...new Set([...rankings.map(row=>row.code),...(retained?inHouse.map(row=>row.code):pins)])];
}
