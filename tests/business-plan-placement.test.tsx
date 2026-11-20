import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner',active:true},profile:{permissions:['HOUSE_OVERVIEW_VIEW','TOOLS_SCHEDULE'],properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseGuestExperiencePulse',()=>({HouseGuestSignals:()=> <section>Existing signals</section>}));
import {OverviewOperationalSurface} from '@/components/OverviewOperationalSurface';
const source={state:'UNAVAILABLE',latestAttempt:'FAILED',value:null} as any;
it('places the optional Owner card after Signals and before House Coverage in the actual shared surface',()=>{
 const html=renderToStaticMarkup(<OverviewOperationalSurface data={undefined} source={source} weather={source} businessPlan={<section data-plan-marker="synthetic">Business plan</section>}/>);
 expect(html.indexOf('data-overview-slot="signals"')).toBeLessThan(html.indexOf('data-plan-marker'));
 expect(html.indexOf('data-plan-marker')).toBeLessThan(html.indexOf('data-overview-slot="coverage"'));
});
it('does not mount the plan slot in the Staff surface even if passed',()=>{
 const html=renderToStaticMarkup(<OverviewOperationalSurface surface="staff" data={undefined} source={source} weather={source} businessPlan={<section data-plan-marker="synthetic">Business plan</section>}/>);
 expect(html).not.toContain('data-plan-marker');expect(html).toContain('data-overview-slot="coverage"');
});
