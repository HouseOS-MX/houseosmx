import {operatingDateFor} from './operating-day';
import {parseLateCheckoutMinute,formatLateCheckoutMinute,type LateCheckoutRecord} from './late-checkout';
import {requirementTimestamp} from './requirement-timestamp';

export type DepartureCheckoutTiming={state:'NOT_DUE'|'DUE';deadline:string;checkoutTime:string};
const validDay=(value:string|null):value is string=>Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value);

/** Planning only, within the caller's existing canonical source lease. This
 * does not renew physical-readiness evidence, release a unit or retire work. */
export function departureCheckoutTiming(input:{propertyId:string;serviceDate:string;sourceAsOf:string;confirmedAt?:string;sourceCurrent:boolean;planningMaxAgeMs:number;complete:boolean;normalCheckout:string;departureCheckout:string|null;currentCheckout:string|null;exactCurrentStay:boolean;lateCheckout?:LateCheckoutRecord|null;at?:Date}):DepartureCheckoutTiming|null{
 const at=input.at??new Date(),instant=at.getTime(),confirmed=Date.parse(input.confirmedAt||''),observed=Date.parse(input.sourceAsOf);
 if(input.propertyId!=='8335835769864192'||!input.sourceCurrent||!input.complete||!input.exactCurrentStay
  ||!Number.isSafeInteger(input.planningMaxAgeMs)||input.planningMaxAgeMs<=0
  ||!Number.isFinite(instant)||!Number.isFinite(confirmed)||!Number.isFinite(observed)||observed>confirmed||confirmed>instant
  ||instant-confirmed>input.planningMaxAgeMs||instant-observed>input.planningMaxAgeMs
  ||!validDay(input.serviceDate)||input.serviceDate!==operatingDateFor(at)
  ||!validDay(input.currentCheckout)||input.currentCheckout!==input.departureCheckout||input.currentCheckout>input.serviceDate)return null;
 const normal=parseLateCheckoutMinute(input.normalCheckout);if(normal===null)return null;
 const late=input.lateCheckout;
 if(late&&(!Number.isFinite(Date.parse(late.approvedAt))||Date.parse(late.approvedAt)>instant||parseLateCheckoutMinute(late.checkoutMinute)===null))return null;
 const checkoutTime=formatLateCheckoutMinute(Math.max(normal,late?.checkoutMinute??normal));
 const deadline=requirementTimestamp(`${input.currentCheckout}T${checkoutTime}`);
 return{state:instant<Date.parse(deadline)?'NOT_DUE':'DUE',deadline,checkoutTime};
}
