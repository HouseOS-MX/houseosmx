// Synthetic amounts/counts only; no Production orders, identifiers or guests.
export const expectedDays=[
 ['2026-08-31',12445,95,133,155],['2026-09-01',11850,108,168,179],
 ['2026-09-02',11185,106,187,228],['2026-09-03',15420,185,243,263],
 ['2026-09-04',17695,185,263,304],['2026-09-05',25625,231,313,345],
 ['2026-09-06',8270,75,101,118],['2026-09-07',10105,115,187,196],
] as const;
export function barReportingFixture(){
 const orders:any[]=[],items:any[]=[],syncs:any[]=[];
 for(const [date,net,count,itemRows,quantity] of expectedDays){
  const voids=date==='2026-09-07'?6:0,voidItems=date==='2026-09-07'?8:0;
  for(let i=0;i<count+voids;i++){
   const total=i<count?(Math.floor(net*100/count)+(i<net*100%count?1:0))/100:99;
   orders.push({service_date:date,parrot_order_uuid:`BAR-SYNTH-${date}-O-${String(i).padStart(4,'0')}`,status:i<count?'FINISHED':'VOIDED',total,total_discounts:0,customers_count:1,created_at:`${date}T18:00:00Z`,finished_at:`${date}T19:00:00Z`,raw:{totalPrice:total}});
  }
  for(let i=0;i<itemRows+voidItems;i++)items.push({service_date:date,parrot_item_uuid:`BAR-SYNTH-${date}-I-${String(i).padStart(4,'0')}`,parrot_order_uuid:`BAR-SYNTH-${date}-O-${String(i%count).padStart(4,'0')}`,item_status:i<itemRows?'ACTIVE':'VOIDED',quantity:1+(i<quantity-itemRows?1:0),total:60});
  syncs.push({id:syncs.length+1,sync_date:date,completed_at:new Date(Date.parse(`${date}T23:59:59-06:00`)+1000).toISOString(),orders_seen:count+voids,items_seen:itemRows+voidItems});
 }
 return{orders,items,syncs};
}
