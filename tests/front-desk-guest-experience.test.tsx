import React from 'react';
import {emptyOverviewSource} from '@/domain/overview-source-result';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {FrontDeskGuestExperience} from '@/components/FrontDeskGuestExperience';
import {HouseGuestExperienceProvider,HouseGuestSignals,HouseGuestExperiencePulse} from '@/components/HouseGuestExperiencePulse';
import {rolePermissions} from '@/config/access/permissions';
const mock=vi.hoisted(()=>({role:'Owner',permissions:'ALL' as string[]|'ALL',properties:['8335835769864192'],verification:'AUTHENTICATED',calls:[] as string[]}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:mock.permissions,properties:mock.properties},user:{id:'synthetic-one',role:mock.role},verification:mock.verification})}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=><a {...props}>{children}</a>}));
vi.mock('@/lib/use-overview-source',()=>({OVERVIEW_OPERATIONAL_REFRESH_MS:60000,useOverviewSource:(o:{url:string;enabled?:boolean})=>{if(o.enabled===false)return {state:'UNAVAILABLE',value:null};mock.calls.push(o.url);if(o.url==='/api/deeper-house?view=risk-count')return {state:'CURRENT',value:{atRisk:4}};return {state:'CURRENT',latestAttempt:'SUCCESS',value:o.url.includes('section=signals')?{signals:{sourceStatus:'CURRENT',active:2,items:mock.role==='Owner'?[{title:'SYNTHETIC Activity concern',category:'Activity value',description:'Synthetic complete activity complaint summary.',severity:'ATTENTION',status:'WATCHING',responsibleFunction:'Operations / Activities',standardLabel:'Activity Value',href:'/operations/signals?signal=synthetic-one'},{title:'SYNTHETIC reception concern',category:'Reception service',description:'Synthetic complete reception complaint summary.',severity:'ATTENTION',status:'WATCHING',responsibleFunction:'Front Desk / Operations',standardLabel:'Human Welcome',href:'/operations/signals?signal=synthetic-two'}]:[{title:'Management review required',severity:'ATTENTION',status:'WATCHING'}]}}:{hostelworld:{rating:8.73,scale:10,reviewCount:1401,asOf:'2026-10-27',sourceStatus:'CURRENT'},hostelworldReadState:'AVAILABLE',reviewCountChange:{state:'AVAILABLE',net:31,fromDate:'2026-10-20',toDate:'2026-10-27'}}}}}));
beforeEach(()=>{mock.role='Owner';mock.permissions='ALL';mock.properties=['8335835769864192'];mock.verification='AUTHENTICATED';mock.calls=[]});
describe('Front Desk released Guest Experience reuse',()=>{
 it('renders both complete summaries, statuses, functions, Standards and canonical detail links',()=>{const html=renderToStaticMarkup(<FrontDeskGuestExperience/>);for(const s of ['Activity value','Reception service','Synthetic complete activity complaint summary.','Synthetic complete reception complaint summary.','ATTENTION','WATCHING','Operations / Activities','Human Welcome','/operations/signals?signal=synthetic-one','/operations/signals?signal=synthetic-two'])expect(html).toContain(s)});
 it('uses the same Signals HTML as Overview with independently generated accessible list IDs',()=>{const front=renderToStaticMarkup(<FrontDeskGuestExperience/>),overview=renderToStaticMarkup(<HouseGuestExperienceProvider><HouseGuestSignals/><HouseGuestExperiencePulse/></HouseGuestExperienceProvider>);const signal=(html:string)=>html.match(/<section[^>]*data-guest-kpi="signals"[\s\S]*?<\/section>/)?.[0]?.replace(/\b(id|aria-controls)="[^"]*"/g,'$1="signals-list"');expect(signal(front)).toBeTruthy();expect(signal(front)).toBe(signal(overview))});
 it('uses current source values instead of the historical screenshot numbers',()=>{const html=renderToStaticMarkup(<FrontDeskGuestExperience/>);for(const s of ['8.73 / 10','1,401 reviews','+31','Oct 20–27'])expect(html).toContain(s);expect(html).not.toContain('1,290')});
 it('shows the Deeper House count and reads only that count plus the two Guest Experience sections',()=>{const html=renderToStaticMarkup(<FrontDeskGuestExperience/>);expect(html).toContain('4 at risk');expect(mock.calls).toEqual(['/api/deeper-house?view=risk-count','/api/operations/guest-experience-pulse?section=hostelworld','/api/operations/guest-experience-pulse?section=signals']);expect(mock.calls.join()).not.toMatch(/finance|payment|guest-intelligence/)});
 it('preserves the server-redacted aggregate presentation for default Reception',()=>{mock.role='Reception';mock.permissions=rolePermissions.Reception;const html=renderToStaticMarkup(<FrontDeskGuestExperience/>);expect(html).toContain('Management review required');expect(html).toContain('active signals');expect(html).not.toContain('Synthetic complete');expect(html).not.toContain('signal=synthetic')});
 it.each(['wrong-property','missing-permission','unverified'])('does not request or render protected data for %s',reason=>{if(reason==='wrong-property')mock.properties=['OTHER'];if(reason==='missing-permission')mock.permissions=['FRONT_DESK_VIEW'];if(reason==='unverified')mock.verification='UNAVAILABLE';const html=renderToStaticMarkup(<FrontDeskGuestExperience/>);expect(html).toContain('unavailable with your current access');expect(mock.calls).toEqual([]);expect(html).not.toContain('1401')});
});


 it('keeps the approved shared hierarchy, one Guest Experience and N/A financial slots without new readers',()=>{
  const snapshot={condition:{state:'LAST_CONFIRMED',asOf:'2026-10-29T18:00:00Z',source:'Synthetic canonical controls',data:{condition:'INCOMPLETE',dataHealth:'INCOMPLETE',reason:'Synthetic full-source explanation',tone:'INCOMPLETE',signalCount:0,controls:{pmsStatus:'FAILED',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:2}}},priorities:{state:'CURRENT',asOf:null,source:'Synthetic Requirements',data:null}} as Parameters<typeof FrontDeskGuestExperience>[0]['snapshot'];
  snapshot!.condition.asOf=new Date().toISOString();
  const html=renderToStaticMarkup(<FrontDeskGuestExperience snapshot={snapshot}><section data-synthetic-context/><section data-synthetic-programming/></FrontDeskGuestExperience>);
  expect(html).toContain('data-control-instrument');expect(html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')).toContain('OPERATIONAL CONTROLS');expect(html).toContain('3/4 controls clear');expect(html.match(/data-guest-experience-pulse/g)).toHaveLength(1);expect(html.match(/>N\/A</g)).toHaveLength(4);
  expect(html.indexOf('data-guest-experience-pulse')).toBeLessThan(html.indexOf('data-house-condition-footer'));expect(html.indexOf('data-house-condition-footer')).toBeLessThan(html.indexOf('data-synthetic-context'));expect(html.indexOf('data-synthetic-context')).toBeLessThan(html.indexOf('data-synthetic-programming'));
  expect(mock.calls).toEqual(['/api/deeper-house?view=risk-count','/api/operations/guest-experience-pulse?section=hostelworld','/api/operations/guest-experience-pulse?section=signals']);
 });

it('keeps the House ring mounted for desk-only access without Staff Overview or financial permissions',()=>{
 mock.role='Reception';
 mock.permissions=['FRONT_DESK_VIEW','HOUSE_STATE_VIEW'];
 const source={...emptyOverviewSource(),latestAttempt:'FAILED' as const,error:'No Staff Overview access'};
 const desk=renderToStaticMarkup(<FrontDeskGuestExperience source={source}/>);
 expect(desk).toContain('data-control-instrument');
 expect(desk).not.toContain('No Staff Overview access');
 expect(desk).not.toContain('MX$');
 mock.permissions=['FRONT_DESK_VIEW'];
 expect(renderToStaticMarkup(<FrontDeskGuestExperience source={source}/>)).not.toContain('data-control-instrument');
});
