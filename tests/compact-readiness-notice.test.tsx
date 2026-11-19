import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {requirementReadiness,type RequirementCreationIssue} from '@/domain/requirement-readiness';
import {classifyLegacyVerificationDebt} from '@/domain/legacy-verification-debt';
import {RequirementReadinessNotice} from '@/components/RequirementReadinessNotice';
const access=vi.hoisted(()=>({profile:null as AccessProfile|null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:access.profile})}));
import {FrontDeskAutomationBridge} from '@/components/FrontDeskAutomationBridge';

const at='2026-11-18T23:01:20.213Z';
const issues:RequirementCreationIssue[]=Array.from({length:24},(_,i)=>({code:'UNRESOLVED_CREATION_TIMESTAMP',status:'UNRESOLVED',sourceRef:`SYNTHETIC-SOURCE-${i}`,rawCreation:'03:27 AM',rawDeadline:'ambiguous deadline'}));
const debt=Array.from({length:69},(_,i)=>classifyLegacyVerificationDebt({sourceRef:`SYNTHETIC-REVIEW-${i}`,sourceTerminal:true,activity:i===0?'ACTIVE':'INACTIVE',obligations:'CLEAR',missingEvidence:'HISTORICAL_ONLY',standardProtection:'NOT_CURRENT',provenance:i===1?{activity:'synthetic evidence',obligations:'synthetic evidence',missingEvidence:'synthetic evidence',standardProtection:'synthetic evidence'}:{}}));
const readiness={...requirementReadiness(issues),legacyVerificationDebt:debt};
const response=()=>Response.json({ok:true,...readiness,confirmedAt:at,sourceState:'LAST_CONFIRMED'});
const profile=(role:keyof typeof rolePermissions):AccessProfile=>({id:'synthetic',label:'Synthetic',mode:'USER',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:['8335835769864192']});
let view:ReactTestRenderer|undefined;
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);access.profile=profile('Owner');const doc=new EventTarget();Object.assign(doc,{visibilityState:'visible'});vi.stubGlobal('document',doc);vi.stubGlobal('window',{setInterval,clearInterval});vi.stubGlobal('fetch',vi.fn(async()=>response()));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
const mount=async()=>{await act(async()=>{view=create(<FrontDeskAutomationBridge/>);});};
const rendered=()=>JSON.stringify(view!.toJSON());
const mainSummary=()=>JSON.stringify(view!.root.findAllByType('summary')[0].children.map(c=>typeof c==='string'?c:typeof c==='number'?c:(c as any).children));

describe('compact shared diagnostic presentation',()=>{
 it('keeps the normal summary concise while preserving every issue, raw value, classification and link in closed Details',()=>{
  const before=structuredClone(readiness),html=renderToStaticMarkup(<RequirementReadinessNotice {...readiness} confirmation={{at,state:'LAST_CONFIRMED'}}/>),summary=html.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)![1];
  expect(summary).toContain('Readiness incomplete');expect(summary).toContain('LAST CONFIRMED');expect(summary).toContain('Details');expect(summary).not.toContain(at);expect(summary).not.toMatch(/24|69|timestamp review|reconciliation/);expect(html).not.toContain('<details open');expect(html).toContain(readiness.message);expect(html).toMatch(new RegExp(`dateTime="${at}"`,'i'));
  for(const issue of issues){expect(html).toContain(issue.sourceRef);expect(html).toContain(issue.rawCreation!);}
  for(const row of debt){expect(html).toContain(row.sourceRef);expect(html).toContain('/operations/historical-clearance?sourceRef='+row.sourceRef);}
  expect(html).toContain('1 historical diagnostic-only');expect(html).toContain('1 active');expect(html).toContain('67 need evidence review');expect(readiness).toEqual(before);
 });
 it('uses the same compact notice without a confirmation in the Requirement queue',()=>{const html=renderToStaticMarkup(<RequirementReadinessNotice {...readiness}/>);expect(html).toContain('Readiness incomplete');expect(html).toContain('View timestamp diagnostics (24)');expect(html).not.toContain('Front Desk controls ·');});
 it.each(['Owner','Reception','Front Desk Lead'] as const)('shows %s the same concise status and existing diagnostic access',(async role=>{access.profile=profile(role);await mount();expect(mainSummary()).toContain('Readiness incomplete');expect(mainSummary()).toContain('LAST CONFIRMED');expect(mainSummary()).not.toContain(at);expect(rendered()).toContain('SYNTHETIC-SOURCE-23');expect(rendered()).toContain('SYNTHETIC-REVIEW-68');expect(fetch).toHaveBeenCalledTimes(1);}));
 it('does not turn a complete saved read into an incomplete warning or invent a ready claim',async()=>{vi.mocked(fetch).mockResolvedValue(Response.json({ok:true,readiness:'COMPLETE',confirmedAt:at,sourceState:'CURRENT'}));await mount();expect(mainSummary()).toContain('CURRENT');expect(mainSummary()).not.toMatch(/incomplete|ready|complete/i);});
 it('keeps current failure alerts outside Details and retains the true last confirmation',async()=>{
  await mount();vi.mocked(fetch).mockResolvedValue(Response.json({ok:false,error:'Saved Front Desk controls are unavailable.'},{status:503}));await act(async()=>{await vi.advanceTimersByTimeAsync(60_000);});
  const alert=view!.root.findByProps({role:'alert'});expect(JSON.stringify(alert.children)).toContain('Front Desk controls unavailable');for(let parent=alert.parent;parent;parent=parent.parent)expect(parent.type).not.toBe('details');expect(mainSummary()).toContain('LAST CONFIRMED');expect(mainSummary()).toContain('Readiness incomplete');expect(rendered()).toContain(at);
 });
 it('shows an initial unavailable alert without manufacturing confirmed evidence',async()=>{vi.mocked(fetch).mockResolvedValue(Response.json({ok:false,error:'Saved controls unavailable.'},{status:503}));await mount();expect(view!.root.findAllByProps({role:'alert'})).toHaveLength(1);expect(view!.root.findAllByType('details')).toHaveLength(0);});
 it.each(['Cleaning','Bar','Volunteer'] as const)('does not grant %s diagnostic access or make reads',async role=>{access.profile=profile(role);await mount();expect(view!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();});
 it('continues denying the wrong property',async()=>{access.profile={...profile('Owner'),properties:['OTHER']};await mount();expect(view!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();});
 it('preserves the existing bounded read, refresh and reopened result without POSTs',async()=>{await mount();expect(fetch).toHaveBeenCalledTimes(1);await act(async()=>{await vi.advanceTimersByTimeAsync(59_999);});expect(fetch).toHaveBeenCalledTimes(1);await act(async()=>{await vi.advanceTimersByTimeAsync(1);});expect(fetch).toHaveBeenCalledTimes(2);await act(async()=>view!.unmount());view=undefined;await mount();expect(mainSummary()).toContain('Readiness incomplete');expect(rendered()).toContain('SYNTHETIC-SOURCE-23');for(const [url,init] of vi.mocked(fetch).mock.calls){expect(url).toBe('/api/front-desk/automation');expect(init?.method).toBeUndefined();}});
});
