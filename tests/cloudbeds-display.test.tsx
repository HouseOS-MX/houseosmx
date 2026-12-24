import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useHistoricalControlScore} from '@/lib/use-historical-control-score';
import {clearClientSecurity,clientSecurityIdentity,establishClientSecurity} from '@/lib/client-security-context';
import {historicalFlows} from '@/server/cloudbeds-display';
import {staleTime} from '@/domain/cloudbeds-display';
const raw=vi.hoisted(()=>vi.fn());
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:raw}));
const at='2026-12-23T22:35:28Z',date='2026-12-23',now=Date.parse(at),propertyId='8335835769864192';
const user={id:'synthetic',role:'Reception'};
let view:ReactTestRenderer|undefined;
beforeEach(()=>{
 vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.useFakeTimers();vi.setSystemTime(now);
 const data=new Map();
 vi.stubGlobal('window',{sessionStorage:{getItem:(key:string)=>data.get(key),setItem:(key:string,value:string)=>data.set(key,value),get length(){return data.size},key:(i:number)=>[...data.keys()][i],removeItem:(key:string)=>data.delete(key)}});
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.unstubAllGlobals();vi.useRealTimers()});

it('keeps a neutral, same-shift score across reloads only in the same authenticated tab and clears it on recovery',async()=>{
 establishClientSecurity(user,null);
 function Score({score,asOf}:{score:number|null;asOf:string|null}){
  const past=useHistoricalControlScore(clientSecurityIdentity(user,null),asOf,score);
  return <span>{past?past.score+' '+staleTime(past.asOf):'none'}</span>
 }
 const draw=async(score:number|null=null,asOf:string|null=null)=>{
  await act(async()=>{const el=<Score score={score} asOf={asOf}/>;if(view)view.update(el);else view=create(el)});
  return view!.root.findByType('span').children[0];
 };
 expect(await draw(98,at)).toBe('none');
 vi.setSystemTime(now+3600000);
 await act(async()=>view!.unmount());view=undefined;
 expect(await draw()).toBe('98 16:35');
 expect(await draw(91,new Date().toISOString())).toBe('none');
 vi.setSystemTime(now+7200000);
 expect(await draw()).toBe('91 17:35');
 vi.setSystemTime(now+86400000);
 expect(await draw()).toBe('none');
 vi.setSystemTime(now+7200000);
 establishClientSecurity({...user,id:'other'},null);
 expect(await draw()).toBe('none');
});
it('returns only the four permitted historical counters when a live snapshot is no longer usable',async()=>{
 const data={date,ok:true,asOf:at,source:'cloudbeds',property:{id:propertyId},counts:{arrivals:0,departures:17,pendingArrivalUnits:0,pendingDepartureUnits:2,revenue:150},guestName:'private'};
 const state={data,source:'CLOUDBEDS_PMS',propertyId,schemaVersion:1,syncedAt:at,domain:'pms-today',serviceDate:date};
 raw.mockResolvedValue({state});
 expect(await historicalFlows(date)).toBeUndefined();
 vi.setSystemTime(now+3600000);
 expect(await historicalFlows(date)).toEqual({date,asOf:at,arrivals:0,departures:17,pendingArrivalUnits:0,pendingDepartureUnits:2});
 expect(await historicalFlows('2026-12-24')).toBeUndefined();
 data.counts.arrivals=-1;
 expect(await historicalFlows(date)).toBeUndefined();
});
