import {describe,expect,it,vi} from 'vitest';
import {dormRounds,saveDormRound} from '@/domain/dorm-round';
import {sharedChecks} from '@/domain/dorm-inspection';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';

const bed=(n:number,room=12)=>({item:{id:'work-'+room+'-'+n,houseRoomId:'room-'+room,roomID:room+'-'+n,bedNumber:n} as CloudbedsWorkItem,hold:'',binding:String(n)});
const beds=[bed(2),bed(5),bed(7)];
const input={room:'room-12',day:'2026-12-28',version:0,checks:sharedChecks.map(c=>c.id)};
const review={...input,version:1,workId:beds[0].item.id,at:'2026-12-28T19:41:00Z',by:'Synthetic desk'};
const setup=()=>({current:vi.fn(()=>true),verify:vi.fn(async()=>true),readRoom:vi.fn(async()=>({'room-12':review}))});

describe('one inspection per dorm',()=>{
 it('groups the physical queue by mapped room and keeps private rooms and ambiguous bed numbers separate',()=>{
  const rooms=dormRounds([...beds,bed(1,13),bed(1,18),bed(2,14),bed(2,14),bed(0,15)].map(b=>b.item));
  expect(rooms.size).toBe(4);
  expect(rooms.get('work-12-5')).toEqual(beds.map(b=>b.item));
  expect(rooms.get('work-13-1')).toHaveLength(1);
 });
 it('records only the included beds in order and reuses the first shared review',async()=>{
  const op=setup();
  expect(await saveDormRound([beds[0],beds[2]],input,op)).toEqual({confirmed:[2,7],pending:[],reason:''});
  expect(op.verify.mock.calls).toEqual([[beds[0],input],[beds[2],{...input,checks:[],version:1}]]);
  expect(op.readRoom).toHaveBeenCalledOnce();
 });
 it('does not write another shared check when the dorm already passed',async()=>{
  const op=setup();
  const existing={...input,version:2,checks:[]};
  expect((await saveDormRound(beds,existing,op)).confirmed).toEqual([2,5,7]);
  expect(op.readRoom).not.toHaveBeenCalled();expect(op.verify).toHaveBeenLastCalledWith(beds[2],existing);
 });
 it('stops at a failed or uncertain save, without replay or claiming the next bed',async()=>{
  const op=setup();op.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await saveDormRound(beds,input,op)).toMatchObject({confirmed:[2],pending:[5,7]});
  expect(op.verify).toHaveBeenCalledTimes(2);
 });
 it('stops if access, assignment or a hold changes while saving',async()=>{
  const op=setup();op.current.mockReturnValueOnce(true).mockReturnValueOnce(false);
  expect(await saveDormRound(beds,input,op)).toMatchObject({confirmed:[2],pending:[5,7]});
  expect(op.verify).toHaveBeenCalledOnce();
 });
 it('does not sign off other beds on a failed or replaced first room review',async()=>{
  for(const change of [{failure:'Floor'},{workId:'another'},{version:2},{day:'2026-12-29'}]){
   const op=setup();op.readRoom.mockResolvedValue({'room-12':{...review,...change}});
   expect((await saveDormRound(beds,input,op)).pending).toEqual([5,7]);expect(op.verify).toHaveBeenCalledOnce();
  }
 });
 it('refuses holds, duplicate identifiers and mixed rooms',async()=>{
  for(const rows of [[beds[0],bed(3,14)],[bed(3),bed(3)],[beds[0],{...beds[1],hold:'maintenance'}]]){
   const op=setup();await saveDormRound(rows,input,op);expect(op.verify).not.toHaveBeenCalled();
  }
 });
});
