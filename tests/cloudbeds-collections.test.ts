import {describe,expect,it} from "vitest";
import {diagnoseCloudbedsPaymentRows,summarizeCloudbedsPaymentRows} from "@/server/cloudbeds-collections";

describe("Cloudbeds Payment Ledger summary",()=>{
 it("includes posted payment, refund and void codes while excluding routed ledger movements",()=>{
  const result=summarizeCloudbedsPaymentRows([
   {internalTransactionCode:"9000",amount:-1000},
   {internalTransactionCode:"9100",amount:-500},
   {internalTransactionCode:"9300A",amount:100},
   {internalTransactionCode:"9200V",amount:50},
   {internalTransactionCode:"9300R",amount:-200},
   {internalTransactionCode:"1100",amount:9999},
  ]);
  expect(result.transactionCount).toBe(4);
  expect(result.refunds).toBe(100);
  expect(result.collected).toBe(1350);
  expect(result.netCollected).toBe(1350);
 });

 it("preserves negative ledger totals instead of hiding reversals",()=>{
  const result=summarizeCloudbedsPaymentRows([
   {internalTransactionCode:"9000A",amount:300},
   {internalTransactionCode:"9000V",amount:100},
  ]);
  expect(result.transactionCount).toBe(2);
  expect(result.refunds).toBe(300);
  expect(result.collected).toBe(-400);
 });

 it("produces aggregate-only reconciliation diagnostics",()=>{
  const result=diagnoseCloudbedsPaymentRows([
   {internalTransactionCode:"9000",amount:-1000,sourceKind:"RESERVATION",externalRelationKind:"PAYMENT",account:null,sourceIdentifier:"private-reservation-id"},
   {internalTransactionCode:"9300R",amount:-200,sourceKind:"HOUSE_ACCOUNT",externalRelationKind:"PAYMENT",account:{category:"DEPOSITS",name:"private-account-name"},sourceIdentifier:"private-house-account-id"},
   {internalTransactionCode:"1100",amount:9999,sourceKind:"RESERVATION"},
  ]);
  expect(result.paymentRows).toBe(2);
  expect(result.includedRows).toBe(1);
  expect(result.routedRows).toBe(1);
  expect(result.includedAmount).toBe(1000);
  expect(result.routedAmount).toBe(200);
  expect(result.bySourceKind).toEqual(expect.arrayContaining([{key:"RESERVATION",count:1,amount:1000},{key:"HOUSE_ACCOUNT",count:1,amount:200}]));
  expect(JSON.stringify(result)).not.toContain("private-");
 });
});
