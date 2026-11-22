import 'server-only';
import {BUSINESS_PLAN_PROPERTY,type BusinessPlanSnapshot,type PlanReviewGuidance,type PlanOutcomeReview} from '@/domain/business-plan';

/** Dated review of existing evidence, not a live feed, a score, or a source-record update.
 * Quarter outcomes survive roadmap rollover without changing their original evidence periods. */
function reviewedOutcomes(snapshot:BusinessPlanSnapshot):PlanOutcomeReview{
 const strategy=snapshot.sources.strategy.url,weekly=snapshot.sources.weekly.url;
 const tools={source:'Saved House OS Tools · revision 2196',url:'/tools/events',asOf:'2026-11-21T13:05:44.535368Z'};
 return {reviewedAt:'2026-11-21T23:14:00Z',items:[
  {id:'financial',label:'Financial & Commercial',period:'1–20 Nov 2026 vs 2025',
   result:'Accommodation revenue MX$1,076,877 vs MX$816,542 (+31.9%).',
   responsibility:'Finance + Deanna',nextAction:'Explain room/bar variances and complete October’s provisional close.',proof:[
    {source:'Accommodation comparison · 20 daily source rows',url:'https://studiomarsu-my.sharepoint.com/personal/mario_studiomarsu_com/Documents/reporting/Operations%20and%20Performance/Apapacho%20%E2%80%94%20October%201%E2%80%93November%2020%20%E2%80%94%202025%20vs%202026.xlsx',asOf:'2026-11-21T13:05:00Z',text:'Exact 1–20 November calendar dates: MX$816,542.14 (2025) → MX$1,076,877.29 (2026), independently summed from 20 daily rows. Commercial dorm/private accommodation only; not collections, profit or attributable plan benefit. Original source ages and revisions remain in the workbook.'},
    {source:'October hostel and Bar/POS comparison',url:'https://studiomarsu-my.sharepoint.com/personal/mario_studiomarsu_com/Documents/reporting/Operations%20and%20Performance/Apapacho%20%E2%80%94%20October%201%E2%80%9331%20%E2%80%94%202025%20vs%202026%20%E2%80%94%20Hostel%20and%20bar.xlsx',asOf:'2026-11-02T09:27:00Z',text:'1–31 October accommodation: MX$1,028,377.29 → MX$1,357,680.95 (+32.0%). Bar/POS after-discount sales, including tax and excluding tips: MX$384,012.50 → MX$601,525 (+56.6%); discounts/gross sales 10.35% → 14.31%. These are distinct revenue bases, not a combined net-sales or profit result. The saved October P&L is PROVISIONAL; November cannot be closed before month end. Growth predates Q4; no causal uplift is claimed.'},
    {source:'Master Strategy · FI-01/02/03',url:strategy,asOf:snapshot.sources.strategy.modifiedAt,text:'Comparable definitions/baseline approval and the +15% total-revenue decision remain OPEN. Preserve the separate +10% room-revenue framework; do not treat either as an approved profit target.'},
   ]},
  {id:'guest',label:'Guest & Product',period:'19–25 Oct 2026 sample',
   result:'Trivia: 16 confirmed participants + debrief. Karaoke: 30; no saved debrief.',
   responsibility:'Event leads + Front Desk / Bar',nextAction:'Complete missing closeouts and evidence the guest-information handoff.',proof:[
    {...tools,text:'19 October Trivia: UNIQUE_EVENT_PARTICIPANTS 16, VERIFIED_MANUAL, recorded 20 October 17:50:14.889 UTC; a substantive debrief is saved. 21 October Karaoke: 30, VERIFIED_MANUAL, recorded 22 October 15:41:14.651 UTC; no debrief saved. Seven sampled 19–25 October plans have no closeoutCompletedAt. Published purposes and success measures exist; this does not establish full acceptance or independent verification.'},
    {source:'Scorecard v23 · guest evidence and limitations',url:snapshot.sources.scorecards.url,asOf:snapshot.sources.scorecards.modifiedAt,text:'The older scorecard reports Trivia 10/67 and Karaoke 28/66, with incomplete closeouts and a weak Front Desk/Bar loop. Those older observations are retained, not silently replaced by later saved facts. The 38-row Guest State worksheet provides key-moment definitions and responses, not proof of delivery.'},
   ]},
  {id:'reliability',label:'Operational Reliability',period:'5–11 Oct 2026; trend not established',
   result:'7/7 Daily Brief editions saved. Management review/action use is not proven.',
   responsibility:'Deanna + functional owners',nextAction:'Verify Brief follow-through and compare repeat failures and verified closures.',proof:[
    {source:'Saved published Daily Brief editions · 5–11 October',url:'/operations/overview',asOf:'2026-10-11T13:05:57.145Z',text:'All seven original editions are retained (version 1; generated about 07:05–07:06 CDMX). Publication is proven; it is not evidence that management reviewed and acted on each Brief. A complete comparable high-impact overdue/verified-closure trend has not been established. Missing evidence is not zero work.'},
    {source:'Q4 Weekly Execution Control · adoption and reliability gates',url:weekly,asOf:snapshot.sources.weekly.modifiedAt,text:'Required operating proof is owner → action → loop → verified resolution. The reviewed House OS operating mode is DEVELOPMENT, explicitly not live operating-performance accountability. App writes and automatic escalation counts cannot certify genuine adoption or repeat-failure reduction.'},
   ]},
  {id:'independence',label:'Management Independence',period:'6 Oct mandate · 15–21 Nov test',
   result:'Operating mandate approved. Comparable October / 15–21 Nov interventions not established.',
   responsibility:'Deanna + managers',nextAction:'Reconcile classified interventions and verify routine resolutions within authority.',proof:[
    {source:'Master Strategy · OM-01 and Owner boundary',url:strategy,asOf:snapshot.sources.strategy.modifiedAt,text:'OM-01 is APPROVED–CLOSED: Deanna leads whole-house operations and delegates operating assignments. Strategy, capital and major envelopes remain with Ownership. Standing responsibility links name Deanna, Michael, Jorge, Tanya, Jose Luis and Valentin; blank planner fields do not remove these responsibilities or prove the original full appointment gate.'},
    {source:'Scorecard v23 + 15–21 November roadmap acceptance',url:weekly,asOf:snapshot.sources.weekly.modifiedAt,text:'No complete, comparable classified October baseline and 15–21 November avoidable-intervention set was established in the bounded evidence review. Actual recommended escalations and verified routine resolutions remain to be evidenced. Do not substitute general audit writes, policy escalation levels or a missing log for actual Owner interventions.'},
   ]},
  {id:'learning',label:'Organizational Learning',period:'19–25 Oct 2026 sample',
   result:'Trivia improvement notes saved; three sampled major activities lack Results/debrief.',
   responsibility:'Event leads + Deanna',nextAction:'Review improvement actions and verify whether the next occurrence improved.',proof:[
    {...tools,text:'Trivia’s saved debrief identifies promotion/pricing and payment follow-up. The sampled Lucha Libre, Beer Pong and Mother Funkers plans lack completed Results/debrief evidence. This demonstrates some recorded learning, not verified follow-through, accepted Standard improvement or recurrence reduction.'},
    {source:'Q4 plan / scorecard reconciliation',url:snapshot.sources.scorecards.url,asOf:snapshot.sources.scorecards.modifiedAt,text:'Four grouped commitments show 100%; displayed 30.8% conflicts with the strict-evidence narrative of 7.7%, while original planner task fields remain Not Started. Different grains and contradictory claims are preserved; no overall completion percentage or capital gain is inferred.'},
   ]},
 ]};
}

/** Reviewed interpretation of the dated import, not evidence of completion or new assignments.
 * Keep private plan text out of public client bundles. The existing saved-read authorization
 * runs before this projection; source facts and source files remain unchanged. */
const tasks:Record<string,PlanReviewGuidance>={
 'Q4-088':{evidence:'This week’s interventions classified as legitimate or avoidable, using the same basis as October.',nextStep:'Review the escalation records and separate routine interventions from matters reserved for Ownership.'},
 'Q4-089':{evidence:'Routine issues resolved by managers, with the applicable authority and verified result recorded.',nextStep:'Confirm the relevant delegated authority and review which routine issues were resolved without owner rescue.'},
 'Q4-090':{evidence:'Escalations containing the fact, impact, proposed action and decision needed.',nextStep:'Check the escalation examples for a recommendation, rather than passing an unexplained problem upward.'},
 'Q4-091':{evidence:'Reserved matters remain with Ownership; routine operating decisions stay within management’s authority.',nextStep:'Check the decision boundary with management; confirm the accountable lead and verifier in the original planner.'},
};
export function withBusinessPlanReview(snapshot:BusinessPlanSnapshot):BusinessPlanSnapshot{
 if(snapshot.propertyId!==BUSINESS_PLAN_PROPERTY)return snapshot;
 const period=snapshot.periods.find(row=>row.start==='2026-11-15'&&row.end==='2026-11-21'&&row.title==='Run management independence test 1'&&row.taskIds.length===4&&row.taskIds.every(id=>Boolean(tasks[id])));
 return {...snapshot,review:{tasks,outcomes:reviewedOutcomes(snapshot),periods:period?{[period.number]:{
  outcome:'Managers handle routine issues independently',
  managementAction:'Deanna and managers: compare this period’s classified interventions and routine resolutions with October.',
  comparison:[
   {label:'Baseline',title:'October avoidable interventions',note:'Comparable count not verified in this import'},
   {label:'This week',title:'Routine resolutions + escalation evidence',note:'Recorded results not verified in this import'},
   {label:'Measured change',title:'UNCONFIRMED',note:'Compare like-for-like records before claiming improvement'},
  ],
  impact:[
   {label:'Operations',text:'Proof that managers resolve routine issues within authority and escalate with a recommendation would demonstrate stronger follow-through.',target:'Routine issues resolved within authority',remainingEvidence:'Verified resolutions and escalation recommendations'},
   {label:'Scalability',text:'Fewer avoidable interventions than October would release owner attention. A repeatable decision and closure process could build management capacity beyond this week; that durable gain is not yet verified.',target:'Fewer avoidable interventions than October',remainingEvidence:'Comparable records and a repeatable closure process'},
   {label:'Money',text:'This week’s proof concerns intervention and resolution records, not revenue. No financial uplift or savings can be attributed from this import.',target:'Financial effect not quantified for this proof',remainingEvidence:'Revenue or savings attribution not established'},
  ],
 }}:{}}};
}
