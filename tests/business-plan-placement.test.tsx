import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner',active:true},profile:{permissions:['HOUSE_OVERVIEW_VIEW','TOOLS_SCHEDULE','GUEST_VIEW'],properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseGuestExperiencePulse',()=>({HouseGuestSignals:()=> <section>Existing signals</section>}));
import {OverviewOperationalSurface} from '@/components/OverviewOperationalSurface';
const source={state:'UNAVAILABLE',latestAttempt:'FAILED',value:null} as any;
it('places the single optional Owner card after countries without moving Signals or House Coverage',()=>{
 const html=renderToStaticMarkup(<OverviewOperationalSurface data={undefined} source={source} weather={source} businessPlan={<section data-plan-marker="synthetic">Business plan</section>}/>);
 expect(html.indexOf('data-overview-slot="signals"')).toBeLessThan(html.indexOf('data-overview-slot="coverage"'));
 expect(html.indexOf('data-overview-slot="coverage"')).toBeLessThan(html.indexOf('data-overview-slot="countries"'));
 expect(html.indexOf('data-overview-slot="countries"')).toBeLessThan(html.indexOf('data-plan-marker'));
 expect(html.indexOf('data-plan-marker')).toBeLessThan(html.indexOf('data-overview-slot="attention"'));
 expect(html.match(/data-plan-marker=/g)).toHaveLength(1);
});
it('does not mount the plan slot in the Staff surface even if passed',()=>{
 const html=renderToStaticMarkup(<OverviewOperationalSurface surface="staff" data={undefined} source={source} weather={source} businessPlan={<section data-plan-marker="synthetic">Business plan</section>}/>);
 expect(html).not.toContain('data-plan-marker');expect(html).toContain('data-overview-slot="coverage"');
});
