import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
import {screeningProperty} from '@/domain/guest-screening';
const db=vi.hoisted(()=>({
 user:vi.fn(),profile:vi.fn(),auth:vi.fn(),source:vi.fn(),cases:vi.fn(),read:vi.fn(),project:vi.fn(),write:vi.fn(),commit:vi.fn()
}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:db.user,authenticateUser:db.auth,authenticateOwnerEmail:db.auth,
 getSharedDocumentRaw:db.read,readSharedDocumentFields:db.project,saveSharedDocument:db.write,commitScreeningEvidence:db.commit}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:db.profile}));
vi.mock('@/server/guest-screening-source',()=>({screeningSource:db.source}));
vi.mock('@/server/guest-case-service',()=>({listGuestCases:db.cases}));
import {GET,POST} from '@/app/api/guest-screening/route';
import {refreshGuestScreening} from '@/server/guest-screening';
const scope='guest-screening-v1-'+screeningProperty;
const url='https://house.test/api/guest-screening';
const get=(suffix='')=>GET(new Request(url+suffix));
const post=(input:object,origin='https://house.test')=>POST(new Request(url,{method:'POST',
 headers:{origin,'content-type':'application/json'},body:JSON.stringify({operationId:randomUUID(),...input})}));
const actor=(role:string)=>({id:role,displayName:role,role,active:true,userCode:'05'});
const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Mexico_City'});
const guest={name:'Morgan Fiction',birthDate:'1992-03-11',reservationID:'R-DEMO',guestID:'G-DEMO',checkIn:today,checkOut:'2099-01-01',inHouse:false};
const reason='Sample reason';
const request={action:'request',name:guest.name,birthDate:guest.birthDate,reason,verified:true};
const documents=new Map<string,{state:any;revision:number}>();
function write(scope:string,state:unknown,expectedRevision:number){
 if((documents.get(scope)?.revision??0)!==expectedRevision)return {ok:false};
 documents.set(scope,{state:structuredClone(state),revision:expectedRevision+1});
 return {ok:true};
}
beforeEach(()=>{
 vi.resetAllMocks();documents.clear();
 db.user.mockResolvedValue(actor('Operations Manager'));
 db.profile.mockResolvedValue({permissions:'ALL',properties:[screeningProperty]});
 db.auth.mockResolvedValue(actor('Night Staff'));
 db.read.mockImplementation((scope:string)=>documents.get(scope)??null);
 db.project.mockImplementation(db.read);
 db.write.mockImplementation(write);
 db.commit.mockImplementation((...args)=>{for(const w of args.slice(0,2))expect(write(w.scope,w.state,w.expectedRevision)).toEqual({ok:true});return {ok:true}});
 db.source.mockResolvedValue({today,asOf:new Date().toISOString(),fresh:true,complete:true,people:[guest]});
 db.cases.mockResolvedValue([]);
});
async function withId(){
 const {id}=await (await post(request)).json();
 const image='data:image/png;base64,'+(await sharp({create:{width:24,height:24,channels:3,background:'white'}}).png().toBuffer()).toString('base64');
 const upload=await post({action:'upload',id,version:1,image,redacted:true});
 expect(upload.status).toBe(200);
 expect((await post({action:'approve',policy:'DENY',reviewOn:'2099-01-01',id,version:2,reason})).status).toBe(200);
 const {alerts:[alert]}=await (await get()).json();
 return {review:id,alert,view:{action:'view',id:alert.id,version:alert.version,pin:'synthetic'}};
}
describe('Guest verification boundary',()=>{
 it('excludes the register and private image scopes from generic shared state',()=>{
  expect(isAllowedSharedScope(scope)).toBe(false);
  expect(isAllowedSharedScope('guest-id-v1-'+screeningProperty+'-'+randomUUID())).toBe(false);
 });
 it('denies signed out, clock, cross-property, unrelated and cross-origin requests before reading the register',async()=>{
  db.user.mockResolvedValueOnce(null);
  expect((await get('?feed=1')).status).toBe(401);
  for(const role of ['Time Clock','Bar','Volunteer']){db.user.mockResolvedValueOnce(actor(role));expect((await get()).status).toBe(403)}
  db.profile.mockResolvedValueOnce({permissions:'ALL',properties:['different']});
  expect((await post(request)).status).toBe(403);
  expect((await post(request,'https://different.test')).status).toBe(403);
  expect(db.read).not.toHaveBeenCalled();expect(documents.size).toBe(0);
 });
 it('validates the public host when the internal Next URL differs',async()=>{
  const send=(origin:string)=>POST(new Request('http://localhost:4058/api/guest-screening',{method:'POST',
   headers:{host:'127.0.0.1:4058',origin,'sec-fetch-site':'same-origin','content-type':'application/json'},
   body:JSON.stringify({...request,operationId:randomUUID()})}));
  expect((await send('http://localhost:4058')).status).toBe(403);
  expect((await send('http://127.0.0.1:4058')).status).toBe(200);
 });
 it('denies malformed data, storage conflicts and corrupt state without reporting success',async()=>{
  expect((await post({...request,verified:false})).status).toBe(400);
  db.write.mockResolvedValue({ok:false});
  expect((await post(request)).status).toBe(409);
  expect(documents.size).toBe(0);
  documents.set(scope,{state:{reviews:[]},revision:1});
  expect((await get()).status).toBe(503);
  expect((await get('?feed=1')).status).toBe(503);
 });
 it('requires a valid redacted image and atomically saves the private WebP, never its original metadata in the register',async()=>{
  const {id}=await (await post(request)).json();
  const upload={action:'upload',id,version:1,redacted:true,image:'data:image/jpeg;base64,ZmFrZQ=='};
  expect((await post(upload)).status).toBe(400);
  expect(db.commit).not.toHaveBeenCalled();
  expect(documents.get(scope)?.state.reviews[0].hasImage).toBe(false);
 });
 it('keeps the active alert private, guards view by case, principal and successful audit, and retains the image until manual removal',async()=>{
  const {review,view}=await withId();
  const privateScope='guest-id-v1-'+screeningProperty+'-'+review;
  const blob=documents.get(privateScope)!.state.webp;
  expect(blob).toBeTruthy();expect(JSON.stringify(documents.get(scope))).not.toContain(blob);
  db.user.mockResolvedValue(actor('Night Staff'));
  const feed=await (await get('?feed=1')).text();
  for(const value of [guest.name,guest.birthDate,guest.reservationID,review,reason,blob])expect(feed).not.toContain(value);
  expect(JSON.parse(feed)).toMatchObject({canManage:false,alerts:[{tone:'red'}]});
  db.auth.mockResolvedValueOnce(actor('Reception'));
  expect((await post(view)).status).toBe(403);
  expect((await post({...view,id:review,version:3})).status).toBe(403);
  db.write.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:false});
  expect((await post(view)).status).toBe(409);
  const served=await post(view);
  expect(served.headers.get('cache-control')).toContain('no-store');
  expect(served.headers.get('content-type')).toBe('image/webp');
  expect(Buffer.from(await served.arrayBuffer()).toString('base64')).toBe(blob);
  expect(documents.get(scope)!.state.history.at(-1)).toMatchObject({id:review,by:'Night Staff',action:'Redacted ID opened'});
  expect(JSON.stringify(documents.get(scope))).not.toContain('synthetic');
  const remove={action:'removeImage',id:review,version:3,reason};
  expect((await post(remove)).status).toBe(403);
  db.user.mockResolvedValue(actor('General Manager'));
  expect((await post({...remove,action:'revoke'})).status).toBe(200);
  expect(documents.get(privateScope)!.state.webp).toBe(blob);
  expect((await post(view)).status).toBe(403);
  expect((await post({...remove,version:4})).status).toBe(200);
  expect(documents.get(privateScope)!.state).toEqual({removed:true});
  expect((await get('?feed=1')).status).toBe(200);
 });
 it('rechecks Cloudbeds on scheduled refresh and preserves open holds when the upstream source fails',async()=>{
  const {alert}=await withId();
  expect((await post({action:'ack',id:alert.id,version:alert.version})).status).toBe(200);
  db.source.mockRejectedValueOnce(Error('private upstream detail'));
  expect(await refreshGuestScreening()).toBe('UNAVAILABLE');
  const out=await (await get('?feed=1')).json();
  expect(out).toMatchObject({fresh:false,alerts:[{ack:{by:'Operations Manager'}}]});
  db.source.mockResolvedValue({today,fresh:true,complete:true,asOf:new Date().toISOString(),people:[{...guest,inHouse:true}]});
  expect(await refreshGuestScreening()).toBe('CURRENT');
  const updated=await (await get('?feed=1')).json();
  expect(updated.alerts[0].stage).toBe('IN_HOUSE');expect(updated.alerts[0].ack).toBeUndefined();
 });
});

describe('Direct manager flags',()=>{
 const flag={action:'flag',name:guest.name,reason};
 const emptySource=()=>({today,asOf:new Date().toISOString(),fresh:true,complete:true,people:[]});

 it.each(['Reception','Front Desk Lead','Night Staff'])('prevents %s from activating a flag even with broad profile permissions',async role=>{
  db.user.mockResolvedValue(actor(role));
  expect((await post(flag)).status).toBe(403);
  expect((await post({...flag,birthDate:guest.birthDate})).status).toBe(403);
  expect(documents.size).toBe(0);
 });

 it.each(['Owner','General Manager','Operations Manager'])('lets %s flag a person without a booking or review date, then find the active record again',async role=>{
  db.user.mockResolvedValue(actor(role));
  db.source.mockResolvedValue(emptySource());
  const saved=await post(flag);
  expect(saved.status).toBe(200);
  const {id}=await saved.json();
  expect(id).toBeTruthy();
  expect((await post({...flag,name:'  Mórgan   FICTION  '})).status).toBe(409);
  const board=await (await get()).json();
  expect(board).toMatchObject({pending:0,active:1,alerts:[],cases:[],
   reviews:[{id,name:guest.name,state:'REVIEW',birthDate:null,reason,by:role}]});
  for(const key of ['caseId','reservationID','reviewOn','expiresOn'])expect(board.reviews[0][key]).toBeUndefined();
  expect(await (await get('?feed=1')).json()).toMatchObject({active:1,pending:0,alerts:[]});
 });

 it.each([
  {birthDate:undefined,basis:'NAME',tone:'amber'},
  {birthDate:guest.birthDate,basis:'NAME_DOB',tone:'red'},
 ])('keeps a $basis match private and shows the right alert on arrival',async({birthDate,basis,tone})=>{
  db.source.mockResolvedValueOnce(emptySource());
  const response=await post({...flag,birthDate});
  expect(response.status).toBe(200);
  const {id}=await response.json();
  expect(await refreshGuestScreening()).toBe('CURRENT');
  expect((await post({...flag,birthDate})).status).toBe(409);
  const manager=await (await get()).json();
  expect(manager).toMatchObject({active:1,pending:0,reviews:[{id,state:'REVIEW',birthDate:birthDate??null}],
   alerts:[{reviewId:id,stage:'TODAY',basis,tone,policy:'REVIEW',confirmed:false}]});
  db.user.mockResolvedValue(actor('Night Staff'));
  const feed=await (await get('?feed=1')).text();
  expect(JSON.parse(feed)).toMatchObject({canManage:false,alerts:[{tone,stage:'TODAY',confirmed:false}]});
  for(const value of [id,guest.name,guest.birthDate,guest.reservationID,guest.guestID,reason])expect(feed).not.toContain(value);
  const desk=await (await get()).json();
  expect(desk).toMatchObject({reviews:[],alerts:[{id:manager.alerts[0].id,basis,tone}]});
  expect(JSON.stringify(desk)).not.toContain(reason);
 });

 it('finds a manager flag at the desk without a reservation and does not create another register entry',async()=>{
  db.source.mockResolvedValue(emptySource());
  const response=await post(flag);
  expect(response.status).toBe(200);
  const {id}=await response.json();
  db.user.mockResolvedValue(actor('Reception'));
  const check=await post({action:'check',name:guest.name,birthDate:guest.birthDate});
  expect(check.status).toBe(200);
  const alert=await check.json();
  expect(await (await get()).json()).toMatchObject({reviews:[],alerts:[
   {id:alert.id,reviewId:id,stage:'MANUAL',basis:'NAME',tone:'amber',arrived:true,confirmed:false},
  ]});
  db.user.mockResolvedValue(actor('Owner'));
  expect(await (await get()).json()).toMatchObject({pending:0,active:1,reviews:[{id,state:'REVIEW'}],alerts:[{id:alert.id}]});
 });
});
