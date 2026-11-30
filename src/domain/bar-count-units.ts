import type {HumanActorAttribution} from './human-attribution';
import type {BarInventoryThreshold} from './bar-inventory-standard';

export type BarCountUnit='BOX'|'BOTTLE';
export type BarBottleQuote={amount:number;currency:'MXN';evidence:string};
export type BarUnitConfirmation={unit:BarCountUnit;confirmedAt:string;actor:HumanActorAttribution;rawPresentationName:string|null;rawPresentationUnit:string|null;pricePerUnitConfirmed:boolean;bottleQuote?:BarBottleQuote};
export const madrilenaSupply={uuid:'0b40af88-3bcd-4a40-8895-bd54553cf893',supplyId:'IN-1793224742914'} as const;
export const validBarBottleQuote=(value:unknown):value is BarBottleQuote=>{
 const q=value as BarBottleQuote|undefined;
 return Boolean(q&&q.currency==='MXN'&&typeof q.amount==='number'&&Number.isFinite(q.amount)&&q.amount>0&&q.amount<=1_000_000&&Math.abs(q.amount*100-Math.round(q.amount*100))<0.000001&&typeof q.evidence==='string'&&q.evidence.trim().length>0&&q.evidence.length<=1000);
};
/** Exact existing identities confirmed by the Owner. No category/name inference
 * or replacement supplier entity; existing source conversions stay unchanged. */
export const barUnitConfirmationTargets:Record<string,{supplyId:string;unit:BarCountUnit}>={
 '68946f30-c548-40f8-b9b4-e7f740730be4':{supplyId:'IN-1788282289422',unit:'BOX'},
 '759e1c8a-7717-4997-935d-9f35e1bcb408':{supplyId:'IN-1788283075696',unit:'BOX'},
 '2077d698-d202-444b-8269-7a93d231a497':{supplyId:'IN-1793743397657',unit:'BOX'},
 'f7952ee9-0350-4f3e-9159-a8f3251cbf39':{supplyId:'IN-1793743616257',unit:'BOX'},
 '4b6c7294-b0cd-4fcd-bd26-6ddc7a39dc80':{supplyId:'IN-1768276390748',unit:'BOX'},
 '826d4047-ccbe-4f3d-8f13-01373a9abdb5':{supplyId:'IN-1788282017908',unit:'BOX'},
 'f5d9bf24-4d2d-4235-b7ee-60a8cd929ab0':{supplyId:'IN-1788282103886',unit:'BOX'},
 '27c94cac-17a6-416d-b28a-aa9afda7348c':{supplyId:'IN-1793224406330',unit:'BOTTLE'},
 '3ceb24b2-01a5-4970-8644-af8b21f96651':{supplyId:'IN-1793224508546',unit:'BOTTLE'},
 '03f3da52-d361-4f65-abe2-ffd1078b3154':{supplyId:'IN-1793224563383',unit:'BOTTLE'},
 '5141c666-1cfb-4a4c-9959-a9bf81f5a830':{supplyId:'IN-1793225033972',unit:'BOTTLE'},
 'a1adbb25-7f18-491a-896b-115c426d957f':{supplyId:'IN-1793224329523',unit:'BOTTLE'},
 '013d9140-2f80-4251-a726-452b228d5597':{supplyId:'IN-1793223891877',unit:'BOTTLE'},
 '1a139bef-7b91-427f-b7d7-d8c4c337ef34':{supplyId:'IN-1793224639622',unit:'BOTTLE'},
 'e54ada26-04c2-47f9-93ac-014599b1a965':{supplyId:'IN-1793224693224',unit:'BOTTLE'},
 '5948da28-eb23-43c1-b166-a78ac1c3b0c1':{supplyId:'IN-1793224231206',unit:'BOTTLE'},
 // Owner confirmed one 1L bottle; Parrot retains its original 1000 mL conversion.
 '0b40af88-3bcd-4a40-8895-bd54553cf893':{supplyId:'IN-1793224742914',unit:'BOTTLE'},
};
type Source={uuid:string;supplyId?:string|null;presentationName:string|null;presentationUnit:string|null;recipeUnit?:string|null;presentationToRecipeMultiplier?:number|null};
export const barUnitLabel=(unit:BarCountUnit)=>unit==='BOX'?'boxes':'bottles';
export function barConfirmedUnit(item:Source,threshold?:BarInventoryThreshold){
 const target=barUnitConfirmationTargets[item.uuid],confirmation=threshold?.unitConfirmation;
 return target&&target.supplyId===item.supplyId&&threshold?.supplyId===item.supplyId&&confirmation?.unit===target.unit&&confirmation.actor?.actorUserId&&Number.isFinite(Date.parse(confirmation.confirmedAt))&&confirmation.rawPresentationName===item.presentationName&&confirmation.rawPresentationUnit===item.presentationUnit?confirmation:null;
}
/** A House OS quote never replaces the retained provider price or a frozen order. */
export function barConfirmedBottleQuote(item:Source,threshold?:BarInventoryThreshold){
 const c=barConfirmedUnit(item,threshold);
 return item.uuid===madrilenaSupply.uuid&&item.supplyId===madrilenaSupply.supplyId&&item.recipeUnit==='MILLILITER'&&item.presentationToRecipeMultiplier===1000&&c?.unit==='BOTTLE'&&validBarBottleQuote(c.bottleQuote)?c.bottleQuote:null;
}
