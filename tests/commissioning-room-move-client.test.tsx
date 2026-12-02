import {afterEach,it,expect,vi} from 'vitest';
import {act,create} from 'react-test-renderer';
import GuestCarePage from '@/app/operations/guest-care/page';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {caseRow,historicalCase} from './helpers/commissioning-room-move-fixture';
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{role:'Reception'},profile:null})}));
afterEach(()=>{vi.unstubAllGlobals();});
it('finds the original OPEN case in explicitly labelled history after reload without offering false resolution',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
 vi.stubGlobal('window',{setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval});
 const past=historicalCase(),current=caseRow({id:'FD-AUTO-MOVE-NEW-123-5-2026-11-11',reservationID:'NEW',blockedUnitIds:['123-5']}),cases=[past,current];
 const fetcher=vi.fn(async(_input:string,_options?:RequestInit)=>Response.json({ok:true,cases,queue:cases.map(c=>({sourceRef:c.id,...guestCareQueueTreatment(c,[])}))}));vi.stubGlobal('fetch',fetcher);
 let tree:any;await act(async()=>{tree=create(<GuestCarePage/>);});
 const text=()=>JSON.stringify(tree.toJSON());expect(text()).toContain('Active (');expect(text()).not.toContain('COMMISSIONING HISTORY');
 const history=()=>tree.root.findAllByType('button').find((b:any)=>b.children.join('').startsWith('History ('));
 await act(async()=>{history().props.onClick();});expect(text()).toContain('COMMISSIONING HISTORY');expect(text()).toContain('Readiness unconfirmed');expect(text()).toContain('Original ');expect(text()).toContain('OPEN');expect(tree.root.findAllByType('button').some((b:any)=>b.children.join('')==='Start care')).toBe(false);
 await act(async()=>{tree.unmount();});await act(async()=>{tree=create(<GuestCarePage/>);});await act(async()=>{history().props.onClick();});expect(text()).toContain('COMMISSIONING HISTORY');expect(fetcher).toHaveBeenCalledTimes(2);expect(fetcher.mock.calls.every(call=>call[0]==='/api/guest-care'&&!call[1]?.method)).toBe(true);
 expect(past.status).toBe('OPEN');expect(past.guestOutcome).toBe('UNKNOWN');await act(async()=>{tree.unmount();});
});
it('keeps subsequent linked human work active rather than letting a prior administrative badge hide it',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.stubGlobal('window',{setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval});
 const c=historicalCase();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,cases:[c],queue:[{sourceRef:c.id,treatment:'ACTIVE',reason:'New linked human work remains current.'}]})));
 let tree:any;await act(async()=>{tree=create(<GuestCarePage/>);});const text=()=>JSON.stringify(tree.toJSON()),buttons=()=>tree.root.findAllByType('button');expect(text()).not.toContain('COMMISSIONING HISTORY');expect(buttons().some((b:any)=>b.children.join('')==='Start care')).toBe(true);
 const history=buttons().find((b:any)=>b.children.join('')==='History (0)');expect(history).toBeDefined();await act(async()=>{history.props.onClick();});expect(text()).not.toContain(c.guest);expect(buttons().some((b:any)=>b.children.join('')==='Start care')).toBe(false);
 await act(async()=>{buttons().find((b:any)=>b.children.join('')==='Active (1)').props.onClick();});expect(text()).toContain(c.guest);expect(buttons().some((b:any)=>b.children.join('')==='Start care')).toBe(true);expect(c.commissioningDisposition).toBeDefined();await act(async()=>{tree.unmount();});
});
