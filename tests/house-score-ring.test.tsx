import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {HouseControlInstrument} from '@/components/HouseControlInstrument';
import {HouseScoreDetails} from '@/components/HouseScoreDetails';
import {houseDayScore} from '@/domain/house-day-score';
import {establishClientSecurity,clearClientSecurity,clientSecurityIdentity} from '@/lib/client-security-context';

const owner={id:'synthetic',role:'Owner'};
const identity=clientSecurityIdentity(owner,null);
const controls={pmsStatus:'LIVE' as const,exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:0};
const asOf='2026-12-29T12:59:58Z';
const score=houseDayScore('2026-12-28',asOf,'LIVE',[
 {key:'preflight',area:'Activities',label:'Karaoke',detail:'2 of 5 checks verified',credit:0},
 {key:'turnover',area:'Operations',label:'Inspection',detail:'All passed',credit:1},
 {key:'closing',area:'Bar',label:'Closing',detail:'Due later',credit:'PENDING'},
 {key:'check',area:'Operations',label:'Housekeeping',detail:'Awaiting confirmation',credit:'UNCONFIRMED'}
]);
const api=vi.fn();
const showModal=vi.fn();
let view:ReactTestRenderer|undefined;
const ring=(scope?:string)=><HouseControlInstrument {...controls} scoreIdentity={scope} tone="CLEAR" signalCount={0}/>;
const mount=async(scope?:string)=>act(async()=>{
 view=create(ring(scope),{createNodeMock:node=>node.type==='dialog'?{showModal}:null});
});
const opener=()=>view!.root.findByProps({'aria-haspopup':'dialog'});
const mocked=(s:unknown)=>({ok:true,json:async()=>({ok:true,score:s})});

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(asOf));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('document',{hidden:false,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',api.mockReset().mockResolvedValue(mocked(score)));
 establishClientSecurity(owner,null);
});
afterEach(async()=>{
 if(view)await act(async()=>view!.unmount());
 view=undefined;clearClientSecurity();vi.unstubAllGlobals();vi.useRealTimers();
});

it('opens a dialog from the live daily score when the older control subset is perfect',async()=>{
 await mount(identity);
 expect(api).toHaveBeenCalledWith('/api/operations/house-score',expect.objectContaining({cache:'no-store'}));
 expect(opener().props['aria-label']).toBe('House score 67% · partial · View points lost');
 expect(view!.root.findAllByType('text')[0].children.join('')).toBe('67%');
 await act(async()=>opener().props.onClick());
 expect(showModal).toHaveBeenCalledOnce();
 expect(view!.root.findByType('dialog').props['aria-label']).toBe('House score details');
});

it('separates missed checks from pending, met and missing evidence',()=>{
 const html=renderToStaticMarkup(<HouseScoreDetails score={score} busy={false} failed={false} refresh={()=>{}}/>);
 expect(html).toContain('−33.33 pts');
 expect(html).toContain('2 of 5 checks verified');
 expect(html).toContain('Due later');
 expect(html).toContain('Awaiting confirmation');
 expect(html).toContain('All passed');
 expect(html).toContain('provisional');
 expect(html.match(/data-loss="true"/g)).toHaveLength(1);
});

it.each([{date:'2026-12-27'},{status:'CLOSED'},{percent:100},{percent:101},{items:null},{asOf:'2026-12-29T11:00:00Z'}])('never falls back to 100 for invalid evidence %j',async patch=>{
 api.mockResolvedValue(mocked({...score,...patch}));
 await mount(identity);
 expect(opener().props['aria-label']).toContain('unavailable');
 expect(view!.root.findAllByType('text')[0].children.join('')).toBe('--');
});

it('drops yesterday immediately at the 07:00 CDMX boundary',async()=>{
 await mount(identity);
 expect(opener().props['aria-label']).toContain('67%');
 await act(async()=>{await vi.advanceTimersByTimeAsync(2000)});
 expect(opener().props['aria-label']).toContain('unavailable');
 expect(api).toHaveBeenCalledTimes(2);
});

it('does not request score details for the staff control subset or an unmatched identity',async()=>{
 await mount();
 expect(view!.root.findAllByType('button')).toHaveLength(0);
 await act(async()=>view!.update(ring('wrong')));
 expect(api).not.toHaveBeenCalled();
 expect(opener().props['aria-label']).toContain('unavailable');
});

it('removes readings on authorization loss even if the previous account had a complete score',async()=>{
 await mount(identity);
 expect(opener().props['aria-label']).toContain('67%');
 clearClientSecurity();
 await act(async()=>view!.update(ring(identity)));
 expect(opener().props['aria-label']).toContain('unavailable');
});
