import 'server-only';
import {BUSINESS_PLAN_PROPERTY,type BusinessPlanSnapshot,type PlanReviewGuidance} from '@/domain/business-plan';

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
 const period=snapshot.periods.find(row=>row.start==='2026-11-15'&&row.end==='2026-11-21'&&row.title==='Run management independence test 1'&&row.taskIds.length===4&&row.taskIds.every(id=>Boolean(tasks[id])));
 if(snapshot.propertyId!==BUSINESS_PLAN_PROPERTY||!period)return snapshot;
 return {...snapshot,review:{tasks,periods:{[period.number]:{
  outcome:'Managers handle routine issues without Mario',
  managementAction:'Confirm recorded accountability; compare this week’s avoidable interventions with October.',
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
 }}}};
}
