import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {requirementCurrentContextFromSources} from '@/server/current-requirement-demand';
import {routineHousekeepingHandoverReminder} from '@/domain/handover-source-reminders';
import {routineRequirement} from './helpers/house-handover-routine';

beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime('2026-12-03T18:00:00Z');});
afterEach(()=>vi.useRealTimers());
const context=(workState:unknown)=>requirementCurrentContextFromSources({runtime:{operatingDate:'2026-12-03',tasks:[],rooms:{},guestCases:[]},tools:{},queue:null,today:null,controls:{},workState});
it('retains a saved OPEN Cleaning record with staff attribution through the actual existing source assembler',()=>{
 const row=routineRequirement(),work={[row.sourceRef]:{status:'OPEN',evidence:[],updatedBy:'Synthetic Cleaner',updatedAt:'2026-12-03T17:55:00Z'}};
 const before=JSON.stringify(work);expect(routineHousekeepingHandoverReminder(row,context(work),false)).toBe(false);expect(JSON.stringify(work)).toBe(before);
});
it('recognizes authoritative absence of saved work without an extra read',()=>{
 const row=routineRequirement();expect(routineHousekeepingHandoverReminder(row,context({}),false)).toBe(true);
});
it.each([undefined,null,[],false,'unavailable'])('does not interpret missing/malformed dated work as a confirmed empty registry: %j',work=>{
 expect(routineHousekeepingHandoverReminder(routineRequirement(),context(work),false)).toBe(false);
});
