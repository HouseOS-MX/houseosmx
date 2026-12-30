import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {directory,contentKey,validateDocument,propertyId} from '@/server/event-documents';
import {fileLimit} from '@/domain/event-documents';
import type {SharedDocument,RoomMoveWrite} from '@/server/house-store';

const deps=vi.hoisted(()=>({access:vi.fn(),actor:vi.fn(),commit:vi.fn(),fields:vi.fn(),read:vi.fn(),batch:vi.fn(),audit:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:deps.access}));
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:deps.actor,withHumanAttribution:(fn:unknown)=>fn}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:deps.fields,getSharedDocumentRaw:deps.read,getSharedDocumentsRaw:deps.batch,commitBriefDocument:deps.commit}));
vi.mock('@/server/binding-store',()=>({appendOperationalEvent:deps.audit}));
import {GET,POST} from '@/app/api/events/documents/route';

const url='https://houseos.invalid/api/events/documents?';
const event='id=event1&date=2026-12-31';
const file='kind=file&team=Security',template='kind=template&team=Security';
const pdf='%PDF-1.6\nTest\n%%EOF';
const read=(query:string)=>GET(new Request(url+query));
const post=(query:string,bytes=pdf,name='Contrato Año Nuevo.pdf')=>POST(new Request(url+query,{method:'POST',
 headers:{'x-brief-action':'save','x-brief-name':encodeURIComponent(name)},body:bytes}));
const upload=(query=event+'&'+file)=>post(query+'&op=upload');
const docs=new Map<string,SharedDocument>();
const role=(id:string,...permissions:string[])=>{
 deps.access.mockResolvedValue({user:{id,userCode:'21'},profile:{permissions,properties:[propertyId]}});
 deps.actor.mockResolvedValue({actorUserId:id,actorName:'Test '+id});
};
beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-30T12:00Z'));
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID',propertyId);
 docs.clear();
 role('planner','EVENTS_VIEW','EVENT_EDIT','EVENT_PUBLISH');
 deps.fields.mockResolvedValue({revision:42,state:{
  people:[{id:'p',authUserId:'lead',active:true}],
  calendarEvents:['event1','event2'].map(id=>({id,type:'ACTIVITY',status:'PUBLISHED',date:'2026-12-31',start:'21:00',end:'02:00',eventLeadPersonId:'p'})),
  eventPlans:['event1','event2'].map(eventId=>({id:'plan'+eventId,eventId,status:'PUBLISHED'}))
 }});
 deps.batch.mockImplementation(async()=>docs);
 deps.read.mockImplementation(async key=>docs.get(key));
 deps.commit.mockImplementation(async(index:RoomMoveWrite,content?:RoomMoveWrite)=>{
  for(const item of [index,content])if(item)docs.set(item.scope,{scope:item.scope,state:item.state,revision:item.expectedRevision+1,updatedAt:new Date().toISOString(),updatedBy:'planner'});
  return {ok:true};
 });
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()});

describe('Private event agreements',()=>{
 it('binds immutable data to one event and team, keeping bytes and digests out of lists',async()=>{
  const created=await (await upload()).json();
  expect(created.file.name).toBe('Contrato Año Nuevo.pdf');
  const id=created.file.id;
  expect(deps.commit).toHaveBeenCalledWith(expect.objectContaining({scope:directory('event1'),expectedRevision:0}),expect.objectContaining({scope:contentKey(id)}),42,expect.objectContaining({eventType:'BRIEF_UPLOAD',actor:'Test planner'}));
  const result=await (await read(event)).json();
  expect(result.files).toEqual([created.file]);expect(result.templates).toEqual([]);
  expect(JSON.stringify(result)).not.toMatch(/base64|digest/);
  const target=event+'&'+file+'&op=download&file='+id;
  expect((await read(target.replace('event1','event2'))).status).toBe(404);
  expect((await read(target.replace('Security','Bar'))).status).toBe(404);
  const response=await read(target);
  expect(response.headers.get('content-disposition')).toContain('attachment;');
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.text()).toBe(pdf);
  expect(deps.audit).toHaveBeenCalledWith(expect.objectContaining({eventType:'BRIEF_DOWNLOAD_REQUESTED'}));
  expect((await upload()).status).toBe(409);
  expect(deps.commit).toHaveBeenCalledTimes(1);
 });
 it('allows assigned leads to attach shared templates while blocking publication, unassigned access and viewer access',async()=>{
  const {file:saved}=await (await upload(template)).json();
  role('lead','EVENTS_VIEW','EVENT_CHECKLIST_EXECUTE');
  expect((await upload(event+'&'+template)).status).toBe(403);
  expect((await read('')).status).toBe(403);
  expect((await read(event)).status).toBe(200);
  expect((await post(event+'&'+file+'&op=attach&file='+saved.id,'')).status).toBe(200);
  expect((await (await read(event)).json()).files[0].fromTemplate).toBe(true);
  expect((await (await read(event.replace('event1','event2'))).json()).files).toEqual([]);
  expect([...docs.keys()].filter(k=>k.startsWith('brief-file-'))).toHaveLength(1);
  role('other','EVENTS_VIEW','EVENT_CHECKLIST_EXECUTE');
  expect((await read(event)).status).toBe(403);
  role('lead','EVENTS_VIEW');
  expect((await read(event)).status).toBe(403);
 });
 it('rejects moved events and stale writes, and makes ended events read-only',async()=>{
  expect((await upload(event.replace('12-31','12-30')+'&'+file)).status).toBe(409);
  deps.commit.mockResolvedValueOnce({ok:false});
  expect((await upload()).status).toBe(409);
  deps.commit.mockResolvedValueOnce({ok:true});
  expect((await upload()).status).toBe(503);
  vi.setSystemTime(new Date('2027-01-02T03:00Z'));
  expect((await upload()).status).toBe(403);
  expect((await (await read(event)).json()).canAttach).toBe(false);
 });
 it('fails closed on missing file, bad data, bad index and audit outage',async()=>{
  const {file:saved}=await (await upload()).json();
  const target=event+'&'+file+'&op=share&file='+saved.id;
  deps.audit.mockRejectedValueOnce(Error('unavailable'));
  expect((await read(target)).status).toBe(503);
  deps.read.mockResolvedValueOnce(null);
  expect((await read(target)).status).toBe(503);
  docs.get(contentKey(saved.id))!.state={base64:'eA=='};
  expect((await read(target)).status).toBe(503);
  docs.get(directory('event1'))!.state={};
  expect((await read(event)).status).toBe(503);
 });
 it('limits uploads and rejects renamed files and unsafe names',async()=>{
  for(const name of ['bad.html','injected\r\nheader.pdf','../party.pdf','masked.pdf.exe'])
   expect((await post(event+'&'+file+'&op=upload',pdf,name)).status).toBe(400);
  expect((await post(event+'&'+file+'&op=upload','x'.repeat(fileLimit+1))).status).toBe(413);
  expect(()=>validateDocument('party.pdf',Buffer.from('bad'))).toThrow();
  expect(()=>validateDocument('party.docx',Buffer.from(pdf))).toThrow();
  expect(deps.commit).not.toHaveBeenCalled();
 });
});
