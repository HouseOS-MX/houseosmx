import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {EventLeadAlerts} from '@/components/EventLeadAlerts';

const access=vi.hoisted(()=>({
 user:{id:'lead',role:'Operations Manager'},profile:{permissions:['EVENTS_VIEW']},verification:'AUTHENTICATED'
}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/handover'}));
const cue={href:'/operations/events/party#event-work-action-sound',title:'Test sound',due:'2026-12-31T19:00',status:'Due soon',blocked:false};
let renderer:ReactTestRenderer;
let watch:{userId:string;incomplete:boolean;cues:typeof cue[]};
const signal=()=>renderer.root.findAllByProps({className:'lead-watch-signal'});
const tick=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});
beforeEach(async()=>{
 vi.useFakeTimers();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',new EventTarget());
 vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:false}));
 watch={userId:'lead',incomplete:false,cues:[{...cue}]};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(watch)));
 await act(async()=>{renderer=create(<EventLeadAlerts/>)});
});
afterEach(async()=>{
 await act(async()=>{renderer.unmount()});
 vi.useRealTimers();vi.unstubAllGlobals();
});

it('signals only real deadlines, keeps the link actionable and does not restart on an unchanged poll',async()=>{
 expect(signal()).toHaveLength(0);
 await tick(2500);
 const layer=signal()[0];
 expect(layer.props['aria-hidden']).toBe('true');
 expect(renderer.root.findByType('a').props.href).toBe(cue.href);
 await tick(60000);
 expect(signal()[0]).toBe(layer);
 await act(async()=>{renderer.root.findByType('button').props.onClick()});
 await tick(60000);
 expect(signal()).toHaveLength(0);
 watch.cues[0].status='Overdue';
 await tick(60000);
 expect(signal()).toHaveLength(1);
 expect(renderer.root.findByType('aside').props.className).toContain('urgent');
 watch.cues=[];
 await act(async()=>{window.dispatchEvent(new Event('event-work-saved'))});
 expect(renderer.toJSON()).toBeNull();
});
it('does not pulse on an empty feed, missing coverage or a mismatched account',async()=>{
 watch.cues=[];
 await tick(2500);
 expect(renderer.toJSON()).toBeNull();
 watch.incomplete=true;
 await tick(60000);
 expect(signal()).toHaveLength(0);
 expect(JSON.stringify(renderer.toJSON())).toContain('Some reminders are unavailable');
 watch={userId:'different',incomplete:false,cues:[cue]};
 await tick(60000);
 expect(signal()).toHaveLength(0);
 expect(JSON.stringify(renderer.toJSON())).not.toContain(cue.title);
});
