import {expect,it} from 'vitest';
import {currentOwnerLabel,releaseRetiredEventOwners} from '@/domain/current-event-owner';
import type {CalendarEvent,RosterPerson} from '@/domain/tools';
const person={id:'r',name:'Former Host',active:false} as RosterPerson;
const event={owner:person.name,id:'a',type:'ACTIVITY',status:'PUBLISHED',date:'2027-01-03',start:'17:00',eventLeadPersonId:person.id} as CalendarEvent;
it('protects role names, outside providers and active people with the same name',()=>{
 expect(currentOwnerLabel(' former host ',[person,person])).toBe('Needs owner');
 expect(currentOwnerLabel('Former Host',[person,{...person,id:'s',active:true}])).toBe('Former Host');
 expect(currentOwnerLabel('Bar',[{...person,name:'Bar'}])).toBe('Bar');
 expect(currentOwnerLabel('DJ',[person])).toBe('DJ');
});
it('marks open future work only, without guessing a new lead or changing past work',()=>{
 const past={...event,date:'2026-12-29'},cancelled={...event,status:'ARCHIVED' as const};
 const [future,original,archive]=releaseRetiredEventOwners([event,past,cancelled],[person],person,{date:'2026-12-30',time:'10:00',iso:''});
 expect(future.owner).toBe('Needs owner');expect(future.eventLeadPersonId).toBeUndefined();
 expect(original).toBe(past);expect(archive).toBe(cancelled);expect(event.owner).toBe('Former Host');
});
