import 'server-only';
import {BUSINESS_PLAN_PROPERTY,type BusinessPlanSnapshot,type PlanReviewGuidance,type PlanOutcomeReview,type PlannerProgressReview} from '@/domain/business-plan';
import plannerProgress from './business-plan-planner-progress.json';

/** Dated review of existing evidence, not a live feed, a score, or a source-record update.
 * Quarter outcomes survive roadmap rollover without changing their original evidence periods. */
function reviewedOutcomes(snapshot:BusinessPlanSnapshot):PlanOutcomeReview{
 const strategy=snapshot.sources.strategy.url,weekly=snapshot.sources.weekly.url;
 const tools={source:'Saved House OS Tools · revision 2196',url:'/tools/events',asOf:'2026-11-21T13:05:44.535368Z'};
 const interventionLogAsOf='2026-12-07T16:37:58.712Z';
 return {reviewedAt:'2026-11-21T23:14:00Z',items:[
  {id:'financial',label:'Financial & Commercial',period:'1–20 Nov 2026 vs 2025',
   signal:{kind:'MEASURED',value:'+31.9%',label:'Room revenue YoY · MX$1.08m'},
   result:'Room revenue +31.9% YoY · MX$1.08m.',
   responsibility:'Finance + Deanna',nextAction:'Close October; explain variances.',proof:[
    {source:'Accommodation comparison · 20 daily source rows',url:'https://studiomarsu-my.sharepoint.com/personal/mario_studiomarsu_com/Documents/reporting/Operations%20and%20Performance/Apapacho%20%E2%80%94%20October%201%E2%80%93November%2020%20%E2%80%94%202025%20vs%202026.xlsx',asOf:'2026-11-21T13:05:00Z',text:'Exact 1–20 November calendar dates: MX$816,542.14 (2025) → MX$1,076,877.29 (2026), independently summed from 20 daily rows. Commercial dorm/private accommodation only; not collections, profit or attributable plan benefit. Original source ages and revisions remain in the workbook.'},
    {source:'October hostel and Bar/POS comparison',url:'https://studiomarsu-my.sharepoint.com/personal/mario_studiomarsu_com/Documents/reporting/Operations%20and%20Performance/Apapacho%20%E2%80%94%20October%201%E2%80%9331%20%E2%80%94%202025%20vs%202026%20%E2%80%94%20Hostel%20and%20bar.xlsx',asOf:'2026-11-02T09:27:00Z',text:'1–31 October accommodation: MX$1,028,377.29 → MX$1,357,680.95 (+32.0%). Bar/POS after-discount sales, including tax and excluding tips: MX$384,012.50 → MX$601,525 (+56.6%); discounts/gross sales 10.35% → 14.31%. These are distinct revenue bases, not a combined net-sales or profit result. Revenue growth alone does not establish a causal plan benefit.'},
    {source:'Saved October P&L v1 · original generated time',url:'/operations/money',asOf:'2026-11-13T21:28:00.428Z',text:'The saved October report is PROVISIONAL, with completeness not recorded in the reviewed evidence. November cannot be closed before month end. No closed-profit result or attributable savings is established here.'},
    {source:'Master Strategy · FI-01/02/03',url:strategy,asOf:snapshot.sources.strategy.modifiedAt,text:'Comparable definitions/baseline approval and the +15% total-revenue decision remain OPEN. Preserve the separate +10% room-revenue framework; do not treat either as an approved profit target.'},
   ]},
  {id:'guest',label:'Guest & Product',period:'19–25 Oct 2026 sample',
   signal:{kind:'RECORDED',value:'16 · 30',label:'Trivia · Karaoke participants'},
   result:'Trivia 16; Karaoke 30 recorded participants.',
   responsibility:'Event leads + FD/Bar',nextAction:'Finish closeouts and handoff proof.',proof:[
    {...tools,text:'19 October Trivia: UNIQUE_EVENT_PARTICIPANTS 16, VERIFIED_MANUAL, recorded 20 October 17:50:14.889 UTC; a substantive debrief is saved. 21 October Karaoke: 30, VERIFIED_MANUAL, recorded 22 October 15:41:14.651 UTC; no debrief saved. Seven sampled 19–25 October plans have no closeoutCompletedAt. Published purposes and success measures exist; this does not establish full acceptance or independent verification.'},
    {source:'Scorecard v23 · guest evidence and limitations',url:snapshot.sources.scorecards.url,asOf:snapshot.sources.scorecards.modifiedAt,text:'The older scorecard reports Trivia 10/67 and Karaoke 28/66, with incomplete closeouts and a weak Front Desk/Bar loop. Those older observations are retained, not silently replaced by later saved facts.'},
   ]},
  {id:'reliability',label:'Operational Reliability',period:'5–11 Oct 2026',
   signal:{kind:'RECORDED',value:'7 / 7',label:'Briefs saved; use not verified'},
   result:'7/7 Briefs saved; use not verified.',
   responsibility:'Deanna + leads',nextAction:'Verify actions and repeat failures.',proof:[
    {source:'Saved published Daily Brief editions · 5–11 October',url:'/operations/overview',asOf:'2026-10-11T13:05:57.145Z',text:'All seven original editions are retained (version 1; generated about 07:05–07:06 CDMX). Publication is proven; it is not evidence that management reviewed and acted on each Brief. The time shown is the last original edition’s generated time.'},
    {source:'Q4 Weekly Execution Control · adoption and reliability gates',url:weekly,asOf:snapshot.sources.weekly.modifiedAt,text:'Required operating proof is owner → action → loop → verified resolution. Deployment and publication do not establish adoption; repeat-failure reduction requires operating evidence.'},
    {source:'Saved House OS evidence review · observation time, 21 November',url:'/operations/overview',asOf:'2026-11-21T23:14:00Z',text:'The bounded read-only review observed operating mode DEVELOPMENT, explicitly not live operating-performance accountability. This is the observation time, not the mode-change time. A complete comparable high-impact overdue/verified-closure trend was not established. Missing evidence is not zero work; app writes and automatic escalation counts do not certify adoption.'},
   ]},
  {id:'independence',label:'Management Independence',period:'7–13 Dec 2026 schedule · logged 7 Dec',
   signal:{kind:'MILESTONE',value:'Started',label:'Owner intervention tracking · 4 avoidable interventions'},
   result:'Owner intervention tracking started. Four avoidable interventions were logged for the 7–13 December schedule.',
   responsibility:'Deanna + managers',nextAction:'Review the four scheduling interventions with the team.',proof:[
    {source:'Master Strategy · OM-01 and Owner boundary',url:strategy,asOf:snapshot.sources.strategy.modifiedAt,text:'OM-01 is APPROVED–CLOSED: Deanna leads whole-house operations and delegates operating assignments. Strategy, capital and major envelopes remain with Ownership.'},
    {source:'Scorecard v23 · original intervention-log limitation',url:snapshot.sources.scorecards.url,asOf:snapshot.sources.scorecards.modifiedAt,text:'The scorecard records that the October avoidable-intervention baseline and intervention log are not yet operating. This is its dated source claim, not proof that no later work occurred.'},
    {source:'Saved evidence reconciliation · observation time, 21 November',url:snapshot.sources.weekly.url,asOf:'2026-11-21T23:14:00Z',text:'No complete, comparable classified October baseline and 15–21 November avoidable-intervention set was established in the bounded review. This is the review time; the linked roadmap defines the acceptance gate, not a new result. Actual recommended escalations and verified routine resolutions remain to be evidenced. Do not substitute general audit writes, policy escalation levels or missing records for actual Owner interventions.'},
    {source:'Open owner intervention log',url:'https://studiomarsu-my.sharepoint.com/personal/mario_studiomarsu_com/_layouts/15/Doc.aspx?sourcedoc=%7B3ACD1F90-7C71-4D02-A84E-6383E2F62D26%7D&file=Apapacho%20-%20Owner%20interventions.xlsx&action=default&mobileredirect=true',asOf:interventionLogAsOf,text:'The 7 December log records four avoidable interventions for the weekly schedule: carrying forward Cleaning coverage, setting up staff profiles, confirming House Manager coverage and correcting a profile name.'},
   ]},
  {id:'learning',label:'Organizational Learning',period:'19–25 Oct 2026 sample',
   signal:{kind:'RECORDED',value:'Saved',label:'Trivia notes; follow-through unverified'},
   result:'Trivia notes saved; follow-through unverified.',
   responsibility:'Event leads + Deanna',nextAction:'Verify the next occurrence.',proof:[
    {...tools,text:'Trivia’s saved debrief identifies promotion/pricing and payment follow-up. The sampled Lucha Libre, Beer Pong and Mother Funkers plans lack completed Results/debrief evidence. This demonstrates some recorded learning, not verified follow-through, accepted Standard improvement or recurrence reduction.'},
    {source:'Scorecard v23 · contradictory completion claims',url:snapshot.sources.scorecards.url,asOf:snapshot.sources.scorecards.modifiedAt,text:'Four grouped commitments show 100%; displayed 30.8% conflicts with the strict-evidence narrative of 7.7%. Different grains and contradictory claims are preserved; no overall completion percentage or capital gain is inferred.'},
   ]},
 ]};
}

/** Reviewed interpretation of the dated import, not evidence of completion or new assignments.
 * Keep private plan text out of public client bundles. The existing saved-read authorization
 * runs before this projection; source facts and source files remain unchanged. */
const tasks:Record<string,PlanReviewGuidance>={
 'Q4-015':{evidence:'Started 7 December 2026. The owner intervention log records four avoidable interventions for the 7–13 December schedule.',nextStep:'Review the entries under Management Independence.'},
 'Q4-088':{evidence:'This week’s interventions classified as legitimate or avoidable, using the same basis as October.',nextStep:'Review the escalation records and separate routine interventions from matters reserved for Ownership.'},
 'Q4-089':{evidence:'Routine issues resolved by managers, with the applicable authority and verified result recorded.',nextStep:'Confirm the relevant delegated authority and review which routine issues were resolved without owner rescue.'},
 'Q4-090':{evidence:'Escalations containing the fact, impact, proposed action and decision needed.',nextStep:'Check the escalation examples for a recommendation, rather than passing an unexplained problem upward.'},
 'Q4-091':{evidence:'Reserved matters remain with Ownership; routine operating decisions stay within management’s authority.',nextStep:'Check the decision boundary with management; confirm the accountable lead and verifier in the original planner.'},
};
export function withBusinessPlanReview(snapshot:BusinessPlanSnapshot):BusinessPlanSnapshot{
 if(snapshot.propertyId!==BUSINESS_PLAN_PROPERTY)return snapshot;
 const period=snapshot.periods.find(row=>row.start==='2026-11-15'&&row.end==='2026-11-21'&&row.title==='Run management independence test 1'&&row.taskIds.length===4&&row.taskIds.every(id=>Boolean(tasks[id])));
 return {...snapshot,review:{tasks,outcomes:reviewedOutcomes(snapshot),plannerProgress:structuredClone(plannerProgress) as PlannerProgressReview,periods:period?{[period.number]:{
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
