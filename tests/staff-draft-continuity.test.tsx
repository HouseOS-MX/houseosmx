import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {expect,it,vi} from 'vitest';
import {clearClientSecurity,establishClientSecurity,pauseClientSecurity} from '@/lib/client-security-context';
import {useStaffDraft} from '@/lib/use-staff-draft';

it('retains the work and original save ID through remount and degraded reads, then clears on account change',async()=>{
 const data=new Map<string,string>();
 const storage={get length(){return data.size;},key:(i:number)=>Array.from(data.keys())[i],setItem:(k:string,v:string)=>data.set(k,v),getItem:(k:string)=>data.get(k)||null,removeItem:(k:string)=>data.delete(k)};
 vi.stubGlobal('sessionStorage',storage);vi.stubGlobal('window',{sessionStorage:storage});vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const user={id:'synthetic-desk',role:'Reception'};
 let editor!:ReturnType<typeof useStaffDraft>,view:ReactTestRenderer|undefined;
 function Form(){editor=useStaffDraft('staff-file:synthetic');return null;}
 try{
  establishClientSecurity(user,null);
  await act(async()=>{view=create(<Form/>);});
  await act(async()=>{editor.change('detail','An unfinished staff record');});
  const original=editor.operationId();
  await act(async()=>{view!.unmount();});
  await act(async()=>{view=create(<Form/>);});
  expect(editor.fields.detail).toBe('An unfinished staff record');
  await act(async()=>{pauseClientSecurity('verification unavailable');});
  expect(editor.operationId()).toBe(original);
  await act(async()=>{establishClientSecurity({...user,id:'other-user'},null);});
  expect(editor.fields).toEqual({});
  await act(async()=>{establishClientSecurity(user,null);});
  expect(editor.fields).toEqual({});
 }finally{if(view)await act(async()=>view!.unmount());clearClientSecurity();vi.unstubAllGlobals();}
});
