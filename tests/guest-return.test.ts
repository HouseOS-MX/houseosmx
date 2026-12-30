import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {GuestCase} from '@/domain/types';
import type {WorkItem} from '@/domain/handover-work';
import type {ScreeningSource} from '@/server/guest-screening-source';
import {supportsReturn} from '@/domain/guest-return';
import {activeReturns,changeReturn,ReturnConflict,returnIdentity,returnSummary,returnToken,withReturn} from '@/server/guest-returns';

const db=vi.hoisted(()=>({get:vi.fn(),save:vi.fn(),arrival:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:db.get,saveSharedDocument:db.save}));
vi.mock('@/server/guest-screening-source',()=>({screeningSource:db.arrival}));

const now=new Date('2026-12-30T14:00:00Z');
const atReturn=new Date('2027-01-04T16:30:00Z');
const recipient={id:'desk',name:'Demo staff'};
const actor={id:'ops',displayName:'Manager'};
const row={id:'case',reservationID:'OLD',time:now.toISOString(),guest:'Demo guest',category:'Complaint',severity:'medium',status:'OPEN'} as GuestCase;
const input={action:'schedule',due:'2027-01-06T09:00',token:returnToken(row)};
const guest={reservationID:'OLD',name:row.guest,guestID:'profile-123',birthDate:null,checkIn:'2026-12-29',checkOut:'2027-01-01',inHouse:true};
const original:ScreeningSource={people:[guest],today:'2026-12-30',asOf:row.time,fresh:true,complete:true};
const back={...guest,reservationID:'NEW',checkIn:'2027-01-04',checkOut:'2027-01-06'};
const latest:ScreeningSource={...original,people:[back],today:'2027-01-04',asOf:atReturn.toISOString()};
const schedule=()=>changeReturn(row,input,actor,recipient);

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(now);
 vi.resetAllMocks();
 db.arrival.mockResolvedValue(original);
 db.get.mockResolvedValue(null);
 db.save.mockImplementation(async(scope:string,state:unknown,revision:number)=>{
  const document={scope,state,revision:revision+1};
  db.get.mockResolvedValue(document);
  return {ok:true,document};
 });
});
afterEach(()=>vi.useRealTimers());

describe('Guest Care return reminder',()=>{
 it('excludes closed, safety, urgent, containment and unrelated records',()=>{
  expect(supportsReturn(row)).toBe(true);
  for(const patch of [{status:'RESOLVED'},{severity:'critical'},{intake:{risk:'unsure'}},{intake:{alertId:'alert'}},
   {category:'Safety'},{conduct:{}},{category:'Late checkout'},{blockedUnitIds:['1']},{noShow:{}}])
   expect(supportsReturn({...row,...patch} as GuestCase)).toBe(false);
 });
 it('requires an individual ID with a unique, current reservation and fresh evidence',()=>{
  expect(returnIdentity(row,original)).toBeDefined();
  for(const people of [[guest,guest],[guest,{...guest,reservationID:'other'}],[{...guest,inHouse:false}],
   ...[guest.reservationID,'','  ','0','unknown',null].map(guestID=>[{...guest,guestID}])])
   expect(returnIdentity(row,{...original,people})).toBeUndefined();
  expect(returnIdentity(row,{...original,fresh:false})).toBeUndefined();
  expect(returnIdentity(row,null)).toBeUndefined();
 });
 it('matches only a later checked-in stay, keeps a durable receipt and never resolves or repeats the case',async()=>{
  const saved=await schedule();
  expect(saved.due).toBe('2027-01-06T15:00:00.000Z');
  expect(db.arrival).toHaveBeenCalledWith(now,'solo-return');
  expect(JSON.stringify(db.save.mock.calls)).not.toMatch(/Demo guest|profile-123|OLD/);
  vi.setSystemTime(atReturn);
  for(const source of [
   {...latest,asOf:original.asOf},{...latest,fresh:false},{...latest,people:[back,back]},
   ...[{inHouse:false},{guestID:'another'},{guestID:null},{reservationID:'OLD'},{checkIn:'2026-12-31'}]
    .map(patch=>({...latest,people:[{...back,...patch}]}))
  ]){
   db.arrival.mockResolvedValue(source);
   const result=await activeReturns([row]);
   expect(result.sourceIssue).toBe(!source.fresh);
   expect(result.watches.get(row.id)?.receipt).toBeUndefined();
  }
  db.arrival.mockRejectedValueOnce(Error('Unavailable'));
  expect((await activeReturns([row])).sourceIssue).toBe(true);
  db.arrival.mockResolvedValue(latest);
  const found=await activeReturns([row]);
  expect(found.watches.size).toBe(1);
  expect(found.watches.get(row.id)?.receipt?.method).toBe('Cloudbeds');
  db.arrival.mockResolvedValue(null);
  expect((await activeReturns([row])).watches).toEqual(found.watches);
  expect((await activeReturns([{...row,status:'RESOLVED'}])).watches.size).toBe(0);
  expect((await activeReturns([{...row,reservationID:'another'}])).watches.size).toBe(0);
  expect(db.save).toHaveBeenCalledTimes(2);
  expect(row.status).toBe('OPEN');
 });
 it('does not defer an earlier commitment or create a second work item for another assignee',async()=>{
  const watch=await schedule();
  const item={id:'masked',source:'Guest Care',ownerId:'another',due:now.toISOString(),priority:'HIGH',
   href:'/operations/guest-care?case=case',blocked:'Check safety',requirementId:'source'} as WorkItem;
  const waiting=withReturn(item,watch,now);
  expect(waiting).toMatchObject({...item,leadId:'desk',href:item.href+'&return=1',status:'Guest return · Waiting'});
  expect(withReturn(item,watch,new Date(watch.due))).toMatchObject({priority:'HIGH',status:'Guest return · Review due'});
 });
 it('allows in-person confirmation with no ID and keeps the backup review if there is no return',async()=>{
  db.arrival.mockResolvedValue(null);
  const saved=await schedule();
  expect(returnSummary(saved,now)).toMatchObject({status:'Waiting',automatic:false});
  expect(returnSummary(saved,new Date(saved.due)).status).toBe('Review due');
  const confirm={action:'confirm',token:returnToken(row,saved)};
  await expect(changeReturn(row,confirm,actor)).rejects.toThrow(ReturnConflict);
  const confirmed=await changeReturn(row,{...confirm,seen:true},actor);
  expect(returnSummary(confirmed,now)).toMatchObject({status:'Check now',confirmed:'Desk'});
  await expect(changeReturn(row,{...confirm,seen:true},actor)).rejects.toThrow(ReturnConflict);
  expect(db.save).toHaveBeenCalledTimes(2);
 });
 it('rejects invalid times, missing recipients, stale records and conflicting writes',async()=>{
  for(const due of ['','2026-12-30T08:00','2027-02-30T12:00','2099-12-31T24:00','2026-01-01T10:00'])
   await expect(changeReturn(row,{...input,due},actor,recipient)).rejects.toThrow(ReturnConflict);
  await expect(changeReturn(row,input,actor)).rejects.toThrow(ReturnConflict);
  await expect(changeReturn({...row,status:'RECOVERY_IN_PROGRESS'},input,actor,recipient)).rejects.toThrow(ReturnConflict);
  expect(db.save).not.toHaveBeenCalled();
  db.save.mockResolvedValueOnce({ok:false});
  await expect(schedule()).rejects.toThrow(ReturnConflict);
 });
});
