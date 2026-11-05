import type {ThreeSOverview} from '@/server/three-s-read';
export const SIGNAL_PRIVATE='PRIVATE_GUEST_SOURCE_EVIDENCE_INVESTIGATION_ACTOR_391';
export function approvedSignalFixture():ThreeSOverview{
  const signalBase={signal_type:'ANOMALY' as const,polarity:'RISK' as const,confidence:null,subject_type:null,occurrence_count:1};
  return {propertyId:'8335835769864192',senses:{devices:[],recentObservations:[],recentMusic:[]},signalRequirements:[],standardAudits:[],
    standards:[{id:'welcome',standard_key:'guest_human_welcome',domain:'GUEST_EXPERIENCE',title:'Human welcome',status:'ACTIVE',owner_function:'Front Desk / Operations'},
      {id:'value',standard_key:'guest_activity_value_pricing_transparency',domain:'GUEST_EXPERIENCE',title:'Activity Value & Pricing Transparency',status:'ACTIVE',owner_function:'Operations / Activities'}] as ThreeSOverview['standards'],
    signals:[{...signalBase,id:'reception',signal_key:'manual-review:reception',title:'Reported poor reception service',standard_id:'welcome',detected_at:'2026-10-26T12:00:00Z',status:'ACTIVE',severity:'ATTENTION',domain:'GUEST_EXPERIENCE',summary:SIGNAL_PRIVATE,subject_id:SIGNAL_PRIVATE,evidence_json:[SIGNAL_PRIVATE],source_json:[SIGNAL_PRIVATE],metrics_json:{manual:{responsibleFunction:'Front Desk / Operations',createdBy:SIGNAL_PRIVATE,note:SIGNAL_PRIVATE}}},
      {...signalBase,id:'value',signal_key:'manual-review:value',title:'Reported poor value and inconsistent activity pricing',standard_id:'value',detected_at:'2026-10-26T11:00:00Z',status:'WATCHING',severity:'ATTENTION',domain:'GUEST_EXPERIENCE',summary:SIGNAL_PRIVATE,subject_id:SIGNAL_PRIVATE,evidence_json:[SIGNAL_PRIVATE],source_json:[SIGNAL_PRIVATE],metrics_json:{manual:{responsibleFunction:'Operations / Activities',createdBy:SIGNAL_PRIVATE,note:SIGNAL_PRIVATE}}}]};
}
