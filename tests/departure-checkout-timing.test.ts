import {describe,expect,it} from 'vitest';
import {departureCheckoutTiming} from '@/domain/departure-checkout-timing';
import type {LateCheckoutRecord} from '@/domain/late-checkout';

const input=(at='2026-11-25T13:20:00Z')=>({propertyId:'8335835769864192',serviceDate:'2026-11-25',sourceAsOf:at,confirmedAt:at,sourceCurrent:true,complete:true,normalCheckout:'11:00',departureCheckout:'2026-11-25',currentCheckout:'2026-11-25',exactCurrentStay:true,at:new Date(at)});
const late:LateCheckoutRecord={reservationID:'SYNTHETIC',guestName:'Synthetic guest',checkoutMinute:810,checkoutTime:'13:30',approvedBy:'Synthetic authorized manager',approvedAt:'2026-11-25T13:00:00Z'};

describe('exact-source departure checkout timing',()=>{
 it.each([['13:00:00','NOT_DUE'],['16:59:59','NOT_DUE'],['17:00:00','DUE'],['17:00:01','DUE']])('respects configured checkout at %s UTC',(clock,state)=>{
  expect(departureCheckoutTiming(input(`2026-11-25T${clock}Z`))).toEqual({state,deadline:'2026-11-25T17:00:00.000Z',checkoutTime:'11:00'});
 });
 it('uses the actual configured checkout instead of a new fixed eleven-o-clock rule',()=>{
  expect(departureCheckoutTiming({...input('2026-11-25T17:10:00Z'),normalCheckout:'12:15'})).toMatchObject({state:'NOT_DUE',deadline:'2026-11-25T18:15:00.000Z'});
 });
 it('honors a valid later approval but never lets an earlier approval shorten normal checkout',()=>{
  expect(departureCheckoutTiming({...input('2026-11-25T19:29:59Z'),lateCheckout:late})).toMatchObject({state:'NOT_DUE',deadline:'2026-11-25T19:30:00.000Z'});
  expect(departureCheckoutTiming({...input('2026-11-25T19:30:00Z'),lateCheckout:late})?.state).toBe('DUE');
  expect(departureCheckoutTiming({...input(),lateCheckout:{...late,checkoutMinute:600,checkoutTime:'10:00'}})?.checkoutTime).toBe('11:00');
 });
 it.each([
  {propertyId:'another-property'}, {serviceDate:'2026-11-26'}, {sourceCurrent:false}, {complete:false}, {exactCurrentStay:false},
  {confirmedAt:undefined}, {confirmedAt:'invalid'}, {sourceAsOf:'invalid'}, {confirmedAt:'2026-11-25T13:20:01Z'},
  {confirmedAt:'2026-11-25T13:19:29.999Z',sourceAsOf:'2026-11-25T13:19:29Z'}, {sourceAsOf:'2026-11-25T13:20:01Z'},
  {currentCheckout:null}, {currentCheckout:'2026-11-24'}, {currentCheckout:'2026-11-26',departureCheckout:'2026-11-26'},
  {normalCheckout:'unknown'}, {currentCheckout:'2026-02-31',departureCheckout:'2026-02-31'},
  {lateCheckout:{...late,approvedAt:'2026-11-25T14:00:00Z'}}, {at:new Date('invalid')},
 ])('retains uncertainty rather than relaxing urgency for incomplete or conflicting evidence %j',patch=>{
  expect(departureCheckoutTiming({...input(),...patch})).toBeNull();
 });
 it('accepts the exact 30-second confirmation boundary without rewriting its clock',()=>{
  const x={...input(),sourceAsOf:'2026-11-25T13:19:29Z',confirmedAt:'2026-11-25T13:19:30Z'};const before=JSON.stringify(x);
  expect(departureCheckoutTiming(x)?.state).toBe('NOT_DUE');expect(JSON.stringify(x)).toBe(before);
 });
 it('keeps the prior operating-day departure overdue across midnight and does not delay it until the next eleven',()=>{
  expect(departureCheckoutTiming({...input('2026-11-26T06:30:00Z')})).toMatchObject({state:'DUE',deadline:'2026-11-25T17:00:00.000Z'});
 });
 it('requires the correct House date at the seven-AM rollover, including month rollover',()=>{
  expect(departureCheckoutTiming(input('2026-11-25T12:59:59Z'))).toBeNull();
  expect(departureCheckoutTiming({...input('2026-12-01T12:59:59Z'),serviceDate:'2026-11-30',currentCheckout:'2026-11-30',departureCheckout:'2026-11-30'})?.state).toBe('DUE');
  expect(departureCheckoutTiming({...input('2026-12-01T13:00:00Z'),serviceDate:'2026-12-01',currentCheckout:'2026-12-01',departureCheckout:'2026-12-01'})?.state).toBe('NOT_DUE');
 });
});
