import {vi} from 'vitest';
import {establishClientSecurity} from '@/lib/client-security-context';

export function startTestDraftSession(){
 const records=new Map<string,string>();
 vi.stubGlobal('sessionStorage',{
  setItem:(key:string,value:string)=>records.set(key,value),
  getItem:(key:string)=>records.get(key)??null,
  removeItem:(key:string)=>records.delete(key),
  key:(index:number)=>Array.from(records.keys())[index]??null,
  get length(){return records.size;}
 });
 establishClientSecurity({id:'synthetic-staff-form',role:'Owner'},null);
}
