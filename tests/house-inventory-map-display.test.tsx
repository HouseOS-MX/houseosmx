import React from 'react';
import {act,create} from 'react-test-renderer';
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {preferredInventoryMap} from '@/domain/house-inventory-map-presentation';
import {HouseInventoryMap} from '@/components/HouseInventoryMap';
import type {InventoryMap,InventoryMapUnit,InventoryMapState} from '@/domain/house-inventory-map';
const now=Date.parse('2026-12-03T17:21:00Z');
function fixture(){const states:InventoryMapState[]=['OCCUPIED','INCOMING','VACANT','CLEANING','INSPECTION','BLOCKED'];const units:InventoryMapUnit[]=states.map((state,i)=>({unitId:'synthetic-'+(i+1),bedNumber:i+1,state,cloudbedsBlock:i===5,houseHold:false,inspectedToday:i===0,reason:'Synthetic unit proof'}));return{propertyId:'8335835769864192',date:'2026-12-03',asOf:'2026-12-03T17:20:00Z',confirmedAt:'2026-12-03T17:20:00Z',current:true,rooms:[{roomId:'room-2',units,mappingUnknown:false},{roomId:'room-1',mappingUnknown:false,units:[{...units[0],unitId:'private',bedNumber:null}]}],unplacedUnits:2} as InventoryMap;}
describe('shared static inventory presentation',()=>{
 it('retains the floor plan and saved inspection across a failed or out-of-order read, and accepts a newer change',async()=>{
  const verified=fixture();verified.workRevision=8;verified.rooms[0].units[0].state='INCOMING';
  let view!:ReturnType<typeof create>;
  await act(async()=>{view=create(<HouseInventoryMap map={verified} now={now}/>)});
  const bed=()=>view.root.findByProps({'data-unit-id':'synthetic-1'}).props;
  expect(bed()['data-state']).toBe('INCOMING');
  const pending=fixture();pending.workRevision=7;pending.rooms[0].units[0].state='INSPECTION';
  for(const sample of [{...pending,current:false},pending,{...pending,workRevision:undefined}]){
   await act(async()=>view.update(<HouseInventoryMap map={sample} now={now}/>));
   expect(view.root.findAll(n=>n.type==='article'&&n.props['data-room-id'])).toHaveLength(27);
   expect(bed()['data-state']).toBe('LAST_CONFIRMED');
   expect(bed()['aria-label']).toContain('Last confirmed · Awaiting arrival');
  }
  pending.workRevision=9;pending.rooms[0].units[0].state='OCCUPIED';
  await act(async()=>view.update(<HouseInventoryMap map={pending} now={now}/>));
  expect(bed()['data-state']).toBe('OCCUPIED');
  await act(async()=>view.unmount());
 });
 it('uses the newer exact arrival when a booking is moved, without discarding a cleaning task',()=>{
  const saved=fixture(),live=fixture();
  const prior=saved.rooms[0].units[0],next=live.rooms[0].units[0];
  Object.assign(prior,{state:'ASSIGNED',occupancy:'VACANT',pendingArrivalCount:1});
  Object.assign(next,{state:'UNKNOWN',occupancy:'VACANT',pendingArrivalCount:0});
  live.asOf=live.confirmedAt=new Date(now).toISOString();
  const merged=()=>preferredInventoryMap(saved,live,now).rooms[0].units[0];
  expect(merged().state).toBe('UNKNOWN');
  live.asOf=saved.asOf;expect(merged().state).toBe('ASSIGNED');
  live.asOf=live.confirmedAt;prior.state='CLEANING';expect(merged().state).toBe('CLEANING');
  // A legacy inspected arrival still agrees with a refreshed exact one-bed assignment.
  prior.state='INCOMING';delete prior.pendingArrivalCount;
  next.state='ASSIGNED';next.pendingArrivalCount=1;expect(merged().state).toBe('INCOMING');
  next.state='UNKNOWN';next.pendingArrivalCount=0;expect(merged().state).toBe('UNKNOWN');
 });
 it('accepts a newer confirmed Cloudbeds unblock, and preserves a block on missing or older evidence',()=>{
  const saved=fixture(),live=fixture();
  const old=saved.rooms[0].units[0],update=live.rooms[0].units[0];
  Object.assign(old,{state:'BLOCKED',cloudbedsBlock:true,houseHold:true,occupancy:'OCCUPIED'});
  Object.assign(update,{state:'OCCUPIED',cloudbedsBlock:false,occupancy:'OCCUPIED'});
  live.asOf=live.confirmedAt=new Date(now).toISOString();
  const merged=()=>preferredInventoryMap(saved,live,now).rooms[0].units[0];
  expect(merged().cloudbedsBlock).toBe(true);
  update.cloudbedsBlockKnown=true;
  expect(merged()).toMatchObject({state:'OCCUPIED',cloudbedsBlock:false,houseHold:true});
  live.asOf=saved.asOf;
  expect(merged().cloudbedsBlock).toBe(true);
 });
 it('colors held beds by Cloudbeds occupancy and reserves red exclusively for Cloudbeds blocks',()=>{
  const map=fixture();
  const units=map.rooms[0].units;
  Object.assign(units[0],{state:'BLOCKED',houseHold:true,occupancy:'OCCUPIED'});
  Object.assign(units[1],{state:'BLOCKED',houseHold:true,occupancy:'VACANT'});
  Object.assign(units[2],{state:'BLOCKED',houseHold:true,occupancy:'INCOMPLETE'});
  const html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);
  expect(html).toMatch(/Bed 1 · Checked in[^"]*House OS hold" data-state="OCCUPIED"|Bed 1 · Checked in[^"]*House OS hold · inspected today" data-state="OCCUPIED"/);
  expect(html).toContain('Bed 2 · State unconfirmed · Do not enter · Synthetic unit proof · House OS hold" data-state="UNKNOWN"');
  expect(html).toContain('Bed 3 · State unconfirmed · Synthetic unit proof · House OS hold" data-state="UNKNOWN"');
  expect(html.match(/data-state="BLOCKED"/g)).toHaveLength(1);
 });
 it('uses only filled people and keeps unavailable units text-only in dorms and privates',()=>{
  const map=fixture();map.rooms[0].units[0].state='UNKNOWN';map.rooms[1].units[0].state='UNKNOWN';
  const html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);
  expect(html.match(/data-state="UNKNOWN"[^>]*><span[^>]*>N\/A<\/span>/g)).toHaveLength(2);
  expect(html).not.toContain('#hollow');
  expect(html).toMatch(/data-state="CLEANING"[^>]*><svg[^>]*><use href="[^"]*#solid"/);
  expect(html).not.toContain('>State unconfirmed<');
  expect(html).not.toContain('>?</');
 });
 it('renders the same map with one legend and no focusable, hover-only or operational control',()=>{const html=renderToStaticMarkup(<HouseInventoryMap map={fixture()} now={now}/>);expect(html.match(/aria-label="Map legend"/g)).toHaveLength(1);expect(html).not.toMatch(/<(a|button|details|dialog|input|select)\b|tabindex=| title=|onclick=/i);expect(html.match(/data-room-id=/g)).toHaveLength(27);expect(html.match(/data-unit-id=/g)).toHaveLength(7);expect(html).toContain('Floor 4');expect(html).toContain('Cloudbeds block');expect(html).not.toContain('H · House OS hold')});
 it('keeps six numbered dorm figures and a singular private-room figure',()=>{const html=renderToStaticMarkup(<HouseInventoryMap map={fixture()} now={now}/>);expect(html).toContain('Bed 1 · Checked in');expect(html).toContain('Bed 6 · Cloudbeds block');expect(html.match(/Private room ·/g)).toHaveLength(1);for(const n of['01','02','03','04','05','06'])expect(html).toContain('>'+n+'</span>')});
 it('does not call an unnumbered dorm unit a private room or invent its bed number',()=>{const map=fixture();Object.assign(map.rooms[0].units[0],{bedNumber:null,state:'UNKNOWN'});map.rooms[0].mappingUnknown=true;const html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);expect(html).toContain('Bed number unconfirmed · State unconfirmed');expect(html.match(/Private room ·/g)).toHaveLength(1);expect(html.match(/data-unit-id=/g)).toHaveLength(7)});
 it('exposes every essential state as an accessible text equivalent',()=>{const html=renderToStaticMarkup(<HouseInventoryMap map={fixture()} now={now}/>);for(const text of['Checked in','Awaiting arrival','Ready to assign','Cleaning pending','Awaiting inspection','Cloudbeds block','inspected today'])expect(html).toContain(text);expect(html.match(/role="img"/g)).toHaveLength(7)});
 it('does not present expired state as current but retains a recorded House hold',()=>{const map=fixture();map.asOf='2026-12-03T17:10:00Z';map.rooms[0].units[2].houseHold=true;const html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);expect(html.match(/data-unit-id=/g)).toHaveLength(7);expect(html).toContain('Last confirmed ·');expect(html).toContain('Bed 3 · Last confirmed · State unconfirmed · Synthetic unit proof · House OS hold');expect(html).not.toContain('data-state="VACANT"');expect(html).toContain('Current unit evidence is unconfirmed')});
 it('does not create physical beds from the configured capacity or an unavailable response',()=>{const html=renderToStaticMarkup(<HouseInventoryMap map={null} now={now}/>);expect(html).not.toContain('data-room-id=');expect(html).not.toContain('data-unit-id=');expect(html.match(/Current unit evidence is unconfirmed/g)).toHaveLength(1)});
 it('names both hold sources accessibly and never calls yesterday or expired proof inspected today',()=>{const map=fixture();map.rooms[0].units[0].houseHold=true;map.rooms[0].units[0].cloudbedsBlock=true;let html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);expect(html).toContain('House OS hold · Cloudbeds block');map.asOf='2026-12-03T17:10:00Z';html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);expect(html).not.toContain(' · inspected today')});
});

it('uses a visible warning instead of a green outline for assigned beds without readiness',()=>{
 const map=fixture();
 Object.assign(map.rooms[0].units[3],{state:'ASSIGNED',occupancy:'VACANT',entryHold:'Do Not Disturb'});
 const html=renderToStaticMarkup(<HouseInventoryMap map={map} now={now}/>);
 expect(html).not.toContain('Front Desk review');
 expect(html).toContain('Bed 04 · Do Not Disturb · Do not enter');
 expect(html).toMatch(/data-state="UNKNOWN"[^>]*><span[^>]*>Hold<\/span>/);
});
