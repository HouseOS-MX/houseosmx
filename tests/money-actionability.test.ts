import {describe,it,expect} from "vitest";
import {applyPaymentAction,paymentStages} from "@/server/payment-action";
import {applyCashRequest} from "@/server/cash-request-action";
import {expenseTaxonomy} from "@/config/finance/expense-taxonomy";
import type {AccessProfile} from "@/config/access/permissions";
const requester:AccessProfile={id:"r",label:"Synthetic requester",mode:"USER",properties:["8335835769864192"],permissions:["PAYMENT_REQUEST_CREATE"]};
const controller:AccessProfile={...requester,id:"c",permissions:["MONEY_CONTROL"]};
const draft={action:"CREATE",vendor:"Synthetic",purpose:"No real purchase",amount:10,due:"2026-09-09"};
describe("Money actionability",()=>{
 it("uses canonical taxonomy and preserves it through budget approval and payment",()=>{
  let result=applyPaymentAction({payments:[],auditTrail:[]},draft,requester,"Requester");
  expect(result.payment.status).toBe("REQUESTED");
  result=applyPaymentAction(result.state,{action:'CLASSIFY',paymentId:result.payment.id,expectedStatus:'REQUESTED',category:expenseTaxonomy[0],bucket:'HOSTEL_OPERATING'},controller,'Controller');
  const approve={action:'APPROVE',paymentId:result.payment.id,expectedStatus:'REVIEWED',period:'2026-09'};
  expect(()=>applyPaymentAction(result.state,approve,requester,'R')).toThrow(/MONEY_CONTROL/);
  result=applyPaymentAction({...result.state,paymentBudgets:[{id:'budget',propertyId:'8335835769864192',period:'2026-09',bucket:'HOSTEL_OPERATING',amount:100,revision:1,history:[]}]},approve,controller,'Controller');
  result=applyPaymentAction(result.state,{action:'SCHEDULE',paymentId:result.payment.id,expectedStatus:'APPROVED',scheduledPaymentDate:'2026-09-09'},controller,'Controller');
  result=applyPaymentAction(result.state,{action:'ADD_EVIDENCE',paymentId:result.payment.id,expectedStatus:'SCHEDULED',kind:'INVOICE',reference:'Invoice 001',note:''},controller,'Controller');
  result=applyPaymentAction(result.state,{action:'RECORD_PAYMENT',paymentId:result.payment.id,expectedStatus:'SCHEDULED',paidAmount:10,paidDate:'2026-09-09'},controller,'Controller');
  expect(result.payment.status).toBe('PAID');expect(result.payment.category).toEqual(expenseTaxonomy[0]);expect(result.state.auditTrail).toHaveLength(6);
 });
 it.each(["free text",{level1:"Operations",level2:"invented",level3:"invented"}])("rejects category outside taxonomy",category=>{const result=applyPaymentAction({payments:[]},draft,controller,'C');expect(()=>applyPaymentAction(result.state,{action:'CLASSIFY',paymentId:result.payment.id,expectedStatus:'REQUESTED',category},controller,"Controller")).toThrow(/category/)});
 it("accepts a review category irrespective of JSON property order",()=>{const c=expenseTaxonomy[0],result=applyPaymentAction({payments:[]},draft,controller,'C');expect(applyPaymentAction(result.state,{action:'CLASSIFY',paymentId:result.payment.id,expectedStatus:'REQUESTED',category:{level3:c.level3,level1:c.level1,level2:c.level2},bucket:'HOSTEL_OPERATING'},controller,"Controller").payment.category).toEqual(c)});
 it("cash creation retains control permission, zero release and server actor",()=>{
  const body={purpose:"Synthetic only",amount:10,due:"2026-09-09",source:"PETTY_CASH",category:expenseTaxonomy[0]};
  const state={cashRequests:[],payments:[],auditTrail:[]};
  expect(()=>applyCashRequest(state,body,requester,"Requester")).toThrow(/MONEY_CONTROL/);
  const result=applyCashRequest(state,body,controller,"Controller");
  expect(result.cashRequest).toMatchObject({status:"REQUESTED",requestor:"Controller",cashReleased:0,category:expenseTaxonomy[0]});expect(state.cashRequests).toEqual([]);
  const submission={...body,requestId:crypto.randomUUID(),detail:"Full shift handoff\nincluding the second line"};
  const first=applyCashRequest(state,submission,controller,"Controller");
  const repeat=applyCashRequest(first.state,submission,controller,"Controller");
  expect(repeat.state).toBe(first.state);expect(repeat.cashRequest.detail).toBe(submission.detail);
  expect(()=>applyCashRequest(first.state,{...submission,detail:"Different facts"},controller,"Controller")).toThrow(/different details/);
  expect(()=>applyCashRequest(state,{...body,status:"PAID"},controller,"Controller")).toThrow();
 });
});
