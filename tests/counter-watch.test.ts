import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {volume,assess,audience,entryTimes} from '@/domain/counter-watch';
import type {ToolsState} from '@/domain/tools';
const min=60000,now=Date.parse('2026-12-17T22:00:00-06:00');
const v={paid:[0,16,16] as [number,number,number],through:now,priorComplete:true};
it('counts only a complete rolling window and rejects old, sparse or recovered readings',()=>{
 expect(volume([now,now-30*min,now-60*min,now-90*min],now,now-120*min)?.paid).toEqual([1,1,1]);
 expect(volume([],now,now-30*min)).toBeNull();
 expect(assess(v,[now-42*min,now-min],now)).toMatchObject({paid:32,entries:2,escalated:false});
 expect(assess(v,[],now+10*min)).toBeNull();
 expect(assess({...v,paid:[20,31,1]},[],now)).toBeNull();
 expect(assess(v,[now-min,now],now)).toBeNull();
 expect(assess(v,[now+1,now+2],now+3)).toBeNull();
});
it('only escalates when both intervals show continued sales and very low entries',()=>{
 const sustained={...v,paid:[12,12,10] as [number,number,number]};
 expect(assess(sustained,[now-min],now)?.escalated).toBe(true);
 expect(assess({...sustained,priorComplete:false},[],now)?.escalated).toBe(false);
 expect(assess(sustained,Array(8).fill(now-65*min),now)?.escalated).toBe(false);
});
it('keeps audit gaps unknown and removes reversed taps',()=>{
 const gameId=randomUUID(),id=randomUUID(),effectiveAt=new Date(now-min).toISOString();
 const row=(revision:number,action:string,at:number)=>({id:action==='ADD'?id:randomUUID(),occurred_at:new Date(at).toISOString(),payload_json:{version:1,gameId,action,entryId:id,country:'MX',revision,commandHash:'test',effectiveAt:action==='UNDO'?effectiveAt:new Date(at).toISOString()}});
 const first=row(1,'OPEN',now-120*min),tap=row(2,'ADD',now-min),undo=row(3,'UNDO',now);
 expect(entryTimes(first,[tap],2,now-90*min)).toEqual([now-min]);
 expect(entryTimes(first,[tap,undo],3,now-90*min)).toEqual([]);
 expect(entryTimes(first,[undo],3,now-90*min)).toBeNull();
});
it('uses linked identities, published shifts and dated or standing managers',()=>{
 const people=['bar','house','lead','absent'].map(id=>({id,active:true,authUserId:id}));
 const clock={date:'2026-12-17',minute:1200};
 const shift={date:clock.date,personId:'bar',function:'Bar',position:'Bar',start:'17:00',end:'00:00',status:'PUBLISHED'};
 const roster={people,scheduleAssignments:[shift,{...shift,personId:'house',function:'Management',position:'House responsible'},{...shift,personId:'absent',status:'DRAFT'}],standingResponsibilityLinks:[{propertyId:'p',key:'bar',personId:'lead'},{propertyId:'p',key:'house',personId:'absent'}]} as unknown as Partial<ToolsState>;
 expect(audience(roster,'p','bar',clock)?.team).toBe(true);
 expect(audience(roster,'p','bar',{...clock,minute:12})?.team).toBe(false);
 expect(audience(roster,'p','lead',clock)?.manager).toBe(true);
 expect(audience(roster,'p','house',clock)?.manager).toBe(true);
 expect(audience(roster,'p','absent',clock)).toEqual({team:false,manager:false});
 expect(audience(roster,'p','stranger',clock)).toBeNull();
});
