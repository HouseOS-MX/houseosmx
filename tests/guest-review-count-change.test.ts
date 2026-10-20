import {describe,expect,it} from 'vitest';
import {compareReviewCounts} from '@/domain/guest-experience-pulse';
const latest={reviewCount:1266,observedDate:'2026-10-19'},previous={reviewCount:1264,observedDate:'2026-10-12'};
describe('retained aggregate review-count comparison',()=>{
 it.each([[1266,2],[1264,0],[1262,-2]])('retains a measured count of %s as net %s', (reviewCount,net)=>expect(compareReviewCounts({...latest,reviewCount},previous)).toEqual({state:'AVAILABLE',net,fromDate:previous.observedDate,toDate:latest.observedDate}));
 it.each([null,undefined])('requires a latest confirmed snapshot (%s)',value=>expect(compareReviewCounts(value,previous)).toMatchObject({state:'UNAVAILABLE',net:null}));
 it.each([null,undefined])('requires a previous confirmed snapshot (%s)',value=>expect(compareReviewCounts(latest,value)).toMatchObject({state:'NO_BASELINE',net:null}));
 it.each([-1,NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1])('never calculates a net change from invalid latest count %s',reviewCount=>expect(compareReviewCounts({...latest,reviewCount},previous)).toMatchObject({state:'UNAVAILABLE',net:null}));
 it.each(['2026-10-19','2026-10-20','invalid','2026-02-30'])('rejects an invalid or non-earlier baseline date %s',observedDate=>expect(compareReviewCounts(latest,{...previous,observedDate})).toMatchObject({state:'NO_BASELINE',net:null}));
 it('preserves both snapshot inputs',()=>{const before=structuredClone({latest,previous});compareReviewCounts(latest,previous);expect({latest,previous}).toEqual(before);});
});
