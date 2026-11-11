import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {ScheduleAssignment} from '@/domain/tools';
vi.mock('@/components/StaffAvatar',()=>({StaffAvatar:({personId,name,context,surface}:any)=><span data-person={personId} data-context={context} data-surface={surface}>{name[0]}</span>}));
import {HousekeepingRoster} from '@/components/HousekeepingRoster';
const row=(id:string,personId?:string,start='08:00'):ScheduleAssignment=>({id,personId,person:'Alex',date:'2026-11-11',function:'Cleaning',position:'Housekeeping 1',start,end:'16:00',status:'PUBLISHED',location:'Apapacho'});
describe('Housekeeping canonical portrait roster',()=>{
 it('uses the exact assignment Person ID and authorized coverage context, preserving hours',()=>{const text=renderToStaticMarkup(<HousekeepingRoster assignments={[row('shift-1','person-1')]}/>);expect(text).toContain('data-person="person-1"');expect(text).toContain('data-context="shift-1"');expect(text).toContain('data-surface="COVERAGE"');expect(text).toContain('08:00–16:00');});
 it('keeps different canonical people with identical names separate',()=>{const text=renderToStaticMarkup(<HousekeepingRoster assignments={[row('s1','p1'),row('s2','p2')]}/>);expect(text.match(/<li/g)).toHaveLength(2);expect(text).toContain('data-person="p1"');expect(text).toContain('data-person="p2"');});
 it('shows one portrait with all shifts for the same canonical person without mutating input',()=>{const rows=[row('s1','p1'),row('s2','p1','18:00')],before=structuredClone(rows),text=renderToStaticMarkup(<HousekeepingRoster assignments={rows}/>);expect(text.match(/<li/g)).toHaveLength(1);expect(text).toContain('08:00–16:00 · 18:00–16:00');expect(rows).toEqual(before);});
 it('never guesses a photo identifier from a legacy name',()=>{const text=renderToStaticMarkup(<HousekeepingRoster assignments={[row('legacy')]}/>);expect(text).not.toContain('data-person=');expect(text).toContain('Alex');});
 it('does not invent anyone for an empty roster',()=>expect(renderToStaticMarkup(<HousekeepingRoster assignments={[]}/>)).not.toContain('<li'));
 it('keeps existing published, date and on-shift filtering at the caller',()=>{const source=readFileSync('src/components/HousekeepingCoverageBridge.tsx','utf8');expect(source).toContain('scheduleTouchesDate(assignment,operatingDate)&&assignment.status==="PUBLISHED"&&assignment.function==="Cleaning"');expect(source).toContain('scheduleActiveAt(assignment,operatingDate,nowMinutes)');expect(source).toContain('<b>Not assigned</b>');});
});
