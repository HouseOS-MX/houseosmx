import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {destination} from '@/server/handover-destination';
import {useHandoverDestination} from '@/lib/use-handover-destination';

const focus=vi.fn(),scrollIntoView=vi.fn(),reveal=vi.fn();
const bed='opaque/reservation?#',date='2026-12-31';
const link=destination('inspection',date,bed);
let renderer:ReactTestRenderer|undefined;
function Probe({ready=true,rows=[bed]}:{ready?:boolean;rows?:string[]}){
 const message=useHandoverDestination('inspection',ready,rows,
  id=>[date,id],reveal,()=>({focus,scrollIntoView} as unknown as HTMLElement));
 return <div>{message}</div>;
}
beforeEach(()=>{
 vi.clearAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{hash:link}});
 vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>setTimeout(fn,0));
 vi.stubGlobal('cancelAnimationFrame',clearTimeout);
});
afterEach(async()=>{
 if(renderer)await act(async()=>renderer!.unmount());
 renderer=undefined;vi.unstubAllGlobals();
});
const render=async(element:React.ReactElement)=>{
 await act(async()=>{if(renderer)renderer.update(element);else renderer=create(element)});
 await act(async()=>{await new Promise(r=>setTimeout(r,20))});
};
it('scopes each destination to the original source, day, and exact saved ID without embedding the ID',()=>{
 expect(link).toMatch(/^#handover-inspection-[a-f0-9]{64}$/);
 expect(destination('inspection','2027-01-01',bed)).not.toBe(link);
 expect(destination('cleaning',date,bed)).not.toBe(link);
 expect(destination('lesson','a','p','m','r')).not.toBe(destination('lesson','b','p','m','r'));
 expect(destination('shift',date,'a')).not.toBe(destination('shift',date,'b'));
});
it('waits for the native data, selects only the requested bed and does not steal focus on later updates',async()=>{
 await render(<Probe ready={false}/>);
 expect(reveal).not.toHaveBeenCalled();
 await render(<Probe rows={['other',bed]}/>);
 await vi.waitFor(()=>expect(focus).toHaveBeenCalledOnce());
 expect(reveal).toHaveBeenCalledWith(bed);
 await render(<Probe rows={['other']}/>);
 expect(scrollIntoView).toHaveBeenCalledOnce();
 expect(JSON.stringify(renderer!.toJSON())).not.toContain('no longer');
});
it('rejects missing and ambiguous matches without selecting a substitute',async()=>{
 for(const rows of [['other'],[bed,bed]]){
  await render(<Probe rows={rows}/>);
  expect(JSON.stringify(renderer!.toJSON())).toContain('Refresh Handover');
 }
 expect(reveal).not.toHaveBeenCalled();
});

it('waits for the room to render even if the next frame arrives before React commits it',async()=>{
 vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{fn(1);return 1});
 function Room(){
  const [open,expand]=React.useState('');
  const message=useHandoverDestination('inspection',true,[bed],
   id=>[date,id],expand,id=>open===id?{focus,scrollIntoView} as unknown as HTMLElement:null);
  return <div>{message}</div>;
 }
 await render(<Room/>);
 await vi.waitFor(()=>expect(focus).toHaveBeenCalledOnce());
 expect(JSON.stringify(renderer!.toJSON())).not.toContain('Refresh Handover');
});
