import {describe,it,expect} from "vitest";
import {applyPaymentAction,paymentStages} from "@/server/payment-action";
import {applyCashRequest} from "@/server/cash-request-action";
import {expenseTaxonomy} from "@/config/finance/expense-taxonomy";
import type {AccessProfile} from "@/config/access/permissions";
const requester:AccessProfile={id:"r",label:"Synthetic requester",mode:"USER",properties:["8335835769864192"],permissions:["PAYMENT_REQUEST_CREATE"]};
const controller:AccessProfile={...requester,id:"c",permissions:["MONEY_CONTROL"]};
const draft={action:"CREATE",vendor:"Synthetic",purpose:"No real purchase",amount:10,due:"2026-09-09",category:expenseTaxonomy[0]};
describe("Money actionability",()=>{
 it("uses canonical structured taxonomy and preserves it through all six independent stages",()=>{
  let result=applyPaymentAction({payments:[],auditTrail:[]},draft,controller,"Controller");
  expect(result.payment.status).toBe("REQUESTED");
  for(const status of paymentStages.slice(1)){
   const action={action:"ADVANCE",paymentId:result.payment.id,expectedStatus:result.payment.status,verificationConfirmed:true};
   expect(()=>applyPaymentAction(result.state,action,requester,"Requester")).toThrow(/MONEY_CONTROL/);
   result=applyPaymentAction(result.state,action,controller,"Controller");
   expect(result.payment.status).toBe(status);expect(result.payment.category).toEqual(draft.category);
  }
  expect(result.state.auditTrail).toHaveLength(6);
 });
 it.each(["free text",{level1:"Operations",level2:"invented",level3:"invented"}])("rejects category outside taxonomy",category=>{expect(()=>applyPaymentAction({payments:[]},{...draft,category},controller,"Controller")).toThrow(/category/)});
 it("accepts a category irrespective of JSON property order",()=>{const c=draft.category;expect(applyPaymentAction({payments:[]},{...draft,category:{level3:c.level3,level1:c.level1,level2:c.level2}},controller,"Controller").payment.category).toEqual(c)});
 it("cash creation retains control permission, zero release and server actor",()=>{
  const body={purpose:"Synthetic only",amount:10,due:"2026-09-09",source:"PETTY_CASH",category:draft.category};
  const state={cashRequests:[],payments:[],auditTrail:[]};
  expect(()=>applyCashRequest(state,body,requester,"Requester")).toThrow(/MONEY_CONTROL/);
  const result=applyCashRequest(state,body,controller,"Controller");
  expect(result.cashRequest).toMatchObject({status:"REQUESTED",requestor:"Controller",cashReleased:0,category:draft.category});expect(state.cashRequests).toEqual([]);
  expect(()=>applyCashRequest(state,{...body,status:"PAID"},controller,"Controller")).toThrow();
 });
});
