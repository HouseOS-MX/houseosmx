import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {paymentRequesterId} from '@/domain/payment-governance';
import type {PaymentRecord} from '@/domain/types';

/** Existing review/approval/settlement authority owns the property payment queue. */
export function canReadPropertyPayments(profile:AccessProfile){
 return (['MONEY_CONTROL','PAYMENT_REQUEST_EDIT','PAYMENT_REQUEST_APPROVE','PAYMENT_REQUEST_REJECT','PAYMENT_RESOLUTION_RECORD'] as const).some(p=>hasPermission(profile,p));
}
export function canReadMoneyData(profile:AccessProfile){return canReadPropertyPayments(profile)||hasPermission(profile,'PAYMENT_REQUEST_CREATE');}
export function projectPayments(payments:PaymentRecord[],profile:AccessProfile,actorId?:string){
 if(canReadPropertyPayments(profile))return payments;
 return actorId&&hasPermission(profile,'PAYMENT_REQUEST_CREATE')?payments.filter(p=>paymentRequesterId(p)===actorId):[];
}
