import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
import {HouseConditionCard} from '@/components/HouseConditionCard';
import type {OverviewRequirementSummary} from '@/domain/overview-house-condition';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-overview-reader',role:'Reception',active:true},verification:'AUTHENTICATED',profile:{permissions:'ALL',properties:['8335835769864192']}})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/overview'}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}>{children}</a>}));
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it.each(['house','staff'] as const)('preserves incomplete/last-confirmed source truth while the %s shared warning count changes',surface=>{
 const at='2026-11-18T12:40:27.964Z';vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at);vi.stubGlobal('fetch',vi.fn());
 const condition={state:'LAST_CONFIRMED' as const,asOf:at,source:'Synthetic saved source',data:{condition:'INCOMPLETE' as const,dataHealth:'INCOMPLETE' as const,reason:'Current operating-date source unavailable'}};
 const summary:OverviewRequirementSummary={population:'INCOMPLETE',active:279,atRisk:235,criticalAtRisk:0,overdue:115,escalated:177,verificationRequired:0,governed:230,sourceTruth:49,governanceGaps:0,ambiguous:50};
 const render=(atRisk:number)=>renderToStaticMarkup(<HouseConditionCard condition={condition} priorities={{state:'LAST_CONFIRMED',asOf:at,source:'Synthetic canonical Requirement population',data:{...summary,atRisk}}} surface={surface}/>);
 expect(render(609)).toContain('609 at risk');const after=render(235);expect(after).toContain('235 at risk');expect(after).toContain('0 verification required');expect(after).toContain('INCOMPLETE');expect(after).toContain('LAST CONFIRMED');expect(after).toContain(at);expect(fetch).not.toHaveBeenCalled();
});
