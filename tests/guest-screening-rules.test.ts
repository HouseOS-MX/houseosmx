import {randomUUID} from 'node:crypto';
import {beforeEach,describe,expect,it} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {GuestCase} from '@/domain/types';
import {screeningProperty,screeningRights,type ScreeningCase} from '@/domain/guest-screening';
import type {ScreenPerson,ScreeningSource} from '@/server/guest-screening-source';
import {apply,board,casesFor,feed,imageFor,initial,reconcile,type Actor,type Input,type Registry} from '@/server/guest-screening-rules';

const at='2026-12-29T18:00:00.000Z',later='2026-12-29T18:04:00.000Z';
const desk:Actor={id:'d',displayName:'Desk',manage:false};
const gm:Actor={id:'m',displayName:'Manager',manage:true};
const profile:AccessProfile={id:'local',label:'Synthetic',mode:'ROLE',permissions:'ALL',properties:'ALL'};
const person:ScreenPerson={reservationID:'booking',guestID:'profile-B',name:'Example Bé',birthDate:'1996-04-15',
 checkIn:'2026-12-30',checkOut:'2027-01-03',inHouse:false};
const referral={id:'complaint',time:at,conduct:{propertyId:screeningProperty,offenseLabel:'Case label',
 reservationID:'booking',blacklistReview:'MANAGEMENT_REVIEW_REQUIRED'}} as GuestCase;
let reg:Registry,source:ScreeningSource,cases:ScreeningCase[];
const reason='Synthetic reason';
const act=(action:string,target?:{id:string;version:number},input:Input={},actor:Actor=gm)=>
 apply(reg,{action,id:target?.id,version:target?.version,operationId:randomUUID(),...input},actor,source,cases,later);
function request(){
 const key=cases[0].people.find(p=>p.name===person.name)!.key;
 act('request',undefined,{key,caseId:referral.id,reason},desk);
 return reg.reviews[0];
}
function approve(){
 const r=request();act('approve',r,{reason,reviewOn:'2027-02-01',policy:'DENY'});return r;
}
function active(overrides:Partial<ScreenPerson>={}){
 approve();source.people=[{...person,...overrides}];reconcile(reg,source,at);return reg.holds[0];
}
beforeEach(()=>{
 reg=initial();
 source={people:[{...person,guestID:'profile-A',name:'Another Person',birthDate:'1993-03-01'},{...person}],
  today:'2026-12-29',fresh:true,complete:true,asOf:at};
 cases=casesFor([referral],reg,source);
});

describe('Eligibility and linked guest conduct requests',()=>{
 it.each(['Owner','General Manager','Operations Manager'])('allows %s to manage only with scope and removal authority',role=>{
  expect(screeningRights({role},profile)).toEqual({feed:true,manage:true,verify:true,approve:true});
  for(const p of [{...profile,properties:[]},{...profile,frontDeskOnly:true as const},
   {...profile,permissions:['GUEST_CASE_VIEW'] as AccessProfile['permissions']}])expect(screeningRights({role},p).manage).toBe(false);
 });
 it.each(['Night Staff','Reception','Front Desk Lead'])('grants %s verification only, never management',role=>{
  expect(screeningRights({role},profile)).toEqual({feed:true,verify:true,manage:false,approve:false});
  expect(screeningRights({role},{...profile,permissions:['FRONT_DESK_VIEW']}).feed).toBe(false);
 });
 it('never promotes an old complaint and only offers same-property, selected or flagged conduct with verified members',()=>{
  const older={...referral,id:'older',conduct:{...referral.conduct!,blacklistReview:'NOT_REQUIRED' as const}};
  const other={...older,id:'wrong',conduct:{...older.conduct,propertyId:'other'}};
  const rows=[older,other,{...referral,id:'no conduct',conduct:undefined},referral];
  expect(casesFor(rows,reg,source,'wrong').map(c=>c.id)).toEqual(['complaint']);
  expect(casesFor(rows,reg,source,'older').map(c=>c.id)).toEqual(['older','complaint']);
  expect(casesFor(rows,reg,{...source,fresh:false})[0].people).toEqual([]);
  expect(JSON.stringify(cases)).not.toContain('profile-B');
  expect(reg.reviews).toEqual([]);expect(reg.holds).toEqual([]);
  act('dismiss',undefined,{caseId:'complaint',reason});expect(casesFor(rows,reg,source)).toEqual([]);
 });
 it('rejects stale member selections and fabricated case links, including unlinked desk requests',()=>{
  source.people[1].birthDate='1992-01-01';expect(()=>request()).toThrow('reservation changed');
  const input={name:person.name,birthDate:person.birthDate,reason,verified:true};
  expect(()=>act('request',undefined,input,desk)).toThrow('valid Guest Care case');
  expect(()=>act('request',undefined,{...input,caseId:'invalid'})).toThrow('valid Guest Care case');
  expect(()=>act('request',undefined,{...input,reason:'Passport 123456789'})).toThrow('document numbers');
  expect(reg.reviews).toHaveLength(0);
 });
 it('identifies only the selected booking member, requires approval and excludes duplicate referrals',()=>{
  const r=request();reconcile(reg,source,at);
  expect(reg.holds).toHaveLength(0);expect(casesFor([referral],reg,source)).toHaveLength(0);
  expect(()=>request()).toThrow('already exists');
  const input={policy:'REVIEW',reviewOn:'2027-01-15',reason};
  expect(()=>act('approve',r,input,desk)).toThrow('Management');
  expect(()=>act('approve',r,{...input,reviewOn:'2026-12-29'})).toThrow('future');
  act('approve',r,input);reconcile(reg,source,later);
  expect(reg.holds).toMatchObject([{name:person.name,policy:'REVIEW',tone:'red',basis:'PROFILE',stage:'UPCOMING'}]);
 });
});

describe('Matching and per-stay decisions',()=>{
 it('keeps weak matches private and permits a different-person clearance only for that person and stay',()=>{
  const h=active({guestID:'new',birthDate:null,name:'  EXAMPLE - Be '});
  expect(h).toMatchObject({tone:'amber',basis:'NAME'});
  act('different',h,{},desk);reconcile(reg,source,later);expect(reg.holds).toHaveLength(1);
  expect(feed(reg,source,later,0).alerts).toHaveLength(0);
  source.people[0].guestID='replacement';reconcile(reg,source,later);
  expect(reg.holds).toHaveLength(2);expect(reg.reviews[0].state).toBe('DENY');
 });
 it('elevates verified full-name and DOB evidence for a new profile, never clears a conflict at the desk',()=>{
  const h=active({guestID:'new',name:'Example Be'});
  expect(h).toMatchObject({basis:'NAME_DOB',tone:'red',confirmed:false});
  act('different',h,{},desk);expect(h.ended).toBeUndefined();
  expect(()=>act('clear',h,{reason},desk)).toThrow('Management');
  act('clear',h,{reason});expect(h.ended).toBe('DECIDED');
 });
 it('elevates a weak match when the same booking receives a corroborating DOB at the desk',()=>{
  active({guestID:'alternate',birthDate:null});
  const result=act('check',undefined,{name:person.name,birthDate:person.birthDate,reservationID:'booking'},desk);
  const same=reg.holds.filter(h=>!h.ended);
  expect(same).toMatchObject([{id:result.id,tone:'red',arrived:true}]);
  act('different',same[0],{},desk);expect(same[0].ended).toBeUndefined();
 });
 it('replaces an obsolete name-only lead for the same profile when a DOB is enriched on a partial feed',()=>{
  const h=active({guestID:'alternate',birthDate:null});source.complete=false;
  source.people[0].birthDate=person.birthDate;reconcile(reg,source,later);
  expect(h.ended).toBe('SOURCE');
  expect(feed(reg,source,later,0).alerts).toMatchObject([{tone:'red'}]);
 });
 it('requires fresh verification if a refused guest is checked in before staff finish recording the outcome',()=>{
  const h=active();act('match',h,{},desk);act('uphold',h,{reason});
  source.today=person.checkIn;source.people[0].inHouse=true;reconcile(reg,source,later);
  expect(h).toMatchObject({stage:'IN_HOUSE',tone:'red',confirmed:false});
  expect(h.response).toBeUndefined();expect(h.ack).toBeUndefined();
  expect(()=>act('handled',h,{reason})).toThrow('restriction first');
 });
 it('keeps unresolved holds through connectivity loss or partial data and closes an explicitly terminal reservation',()=>{
  const h=active();source.people=[];source.fresh=false;
  reconcile(reg,source,later);expect(h.ended).toBeUndefined();
  source.fresh=true;source.complete=false;reconcile(reg,source,later);expect(h.ended).toBeUndefined();
  source.closed=['booking'];reconcile(reg,source,later);expect(h.ended).toBe('SOURCE');
  source.closed=[];source.people=[{...person}];reconcile(reg,source,later);
  expect(reg.holds[1].id).not.toBe(h.id);
 });
 it('preserves a manager acknowledgment on refresh and re-arms on a new day, physical arrival and check-in',()=>{
  const h=active();act('ack',h);reconcile(reg,source,later);
  expect(h.ack?.by).toBe('Manager');expect(reg.holds).toHaveLength(1);
  source.today='2026-12-30';reconcile(reg,source,later);expect(h.ack).toBeUndefined();expect(h.stage).toBe('TODAY');
  act('ack',h);act('arrived',h,{},desk);expect(h.ack).toBeUndefined();
  act('ack',h);source.people[0].inHouse=true;reconcile(reg,source,later);
  expect(h).toMatchObject({tone:'red',stage:'IN_HOUSE',raisedAt:later});expect(h.ack).toBeUndefined();
 });
 it('requires a current version and a manager, and refuses duplicate operation IDs',()=>{
  const h=active(),old={...h},operationId=randomUUID();
  expect(()=>act('ack',h,{},desk)).toThrow('Management');
  act('ack',h,{operationId});
  expect(()=>act('ack',h,{operationId})).toThrow('already recorded');
  expect(()=>act('arrived',old,{},desk)).toThrow('record changed');
  expect(()=>act('ack',h)).toThrow('already took charge');
  expect(h.ended).toBeUndefined();expect(reg.history.filter(x=>x.action==='Manager took charge')).toHaveLength(1);
 });
 it('requires a reason and a confirmed identity before refusing, and alerts again if check-in still occurred',()=>{
  const h=active();
  expect(()=>act('uphold',h,{reason})).toThrow('identity first');
  act('match',h,{},desk);expect(()=>act('clear',h,{reason})).toThrow('stay exception');
  expect(()=>act('uphold',h)).toThrow();act('uphold',h,{reason});
  expect(h.ended).toBeUndefined();act('handled',h,{reason});reconcile(reg,source,later);
  expect(reg.holds).toHaveLength(1);
  source.today=person.checkIn;source.people[0].inHouse=true;reconcile(reg,source,later);
  expect(reg.holds[1]).toMatchObject({stage:'IN_HOUSE',tone:'red',confirmed:false});
 });
 it('limits exceptions to the specific person, reservation and date range',()=>{
  const h=active();act('match',h,{},desk);act('override',h,{reason});
  source.today=person.checkIn;source.people[0].inHouse=true;reconcile(reg,source,later);
  expect(feed(reg,source,later,0).alerts).toHaveLength(0);
  source.people[0].checkOut='2027-01-04';reconcile(reg,source,later);
  expect(feed(reg,source,later,0).alerts).toHaveLength(1);
 });
 it('does not equate manual checks to PMS stays and never interprets incomplete source coverage as clearance',()=>{
  approve();source.fresh=false;
  const no=act('check',undefined,{name:'Another Person'},desk);expect(no.message).toMatch(/incomplete/i);
  const hit=act('check',undefined,{name:person.name,birthDate:person.birthDate},desk);
  reconcile(reg,source,later);expect(reg.holds).toMatchObject([{id:hit.id,stage:'MANUAL',tone:'red'}]);
 });
 it('ends existing holds on revocation and prevents future matches without erasing the original action',()=>{
  const h=active(),r=reg.reviews[0];act('revoke',r,{reason});reconcile(reg,source,later);
  expect(r.state).toBe('REVOKED');expect(h.ended).toBe('ENDED');
  source.people=[{...person,reservationID:'new booking'}];reconcile(reg,source,later);
  expect(feed(reg,source,later,0).alerts).toHaveLength(0);
  expect(reg.history.find(entry=>entry.action==='Restriction revoked')?.reason).toBe(reason);
 });
 it('ends a restriction on expiry and preserves the audit',()=>{
  const h=active();act('renew',reg.reviews[0],{reason,reviewOn:'2027-01-02',expiresOn:'2027-01-03'});
  source.today='2027-01-03';reconcile(reg,source,later);
  expect(h.ended).toBe('ENDED');expect(reg.reviews[0].state).toBe('EXPIRED');
  expect(reg.history.some(l=>l.action==='Restriction expired')).toBe(true);
 });
});

describe('Restricted screening evidence',()=>{
 it('omits guest names, DOB, booking/profile keys, notes and IDs from shared alerts and limits detail at the desk',()=>{
  const h=active();act('ack',h);reg.feed=feed(reg,source,later,3);
  const body=JSON.stringify(reg.feed);
  for(const secret of [person.name,person.birthDate!,person.guestID!,person.reservationID,reg.reviews[0].id,h.key,reason])expect(body).not.toContain(secret);
  const verifier=board(reg,desk,source,cases),manager=board(reg,gm,source,cases);
  expect(verifier.reviews).toHaveLength(0);expect(verifier.alerts[0].savedName).toBe(person.name);
  expect(JSON.stringify(verifier)).not.toContain(reason);
  for(const detail of [verifier.alerts[0],manager.alerts[0]]){
   expect(detail).not.toHaveProperty('member');expect(detail).not.toHaveProperty('key');
  }
  expect(manager.history.some(x=>x.reason===reason)).toBe(true);
  expect(manager.reviews[0].birthDate).toBe(person.birthDate);expect(JSON.stringify(manager)).not.toContain(person.guestID!);
 });
 it('requires redaction, restricts image access to a current eligible check and reopens verification on removal',()=>{
  const h=active(),r=reg.reviews[0];
  expect(()=>act('upload',r)).toThrow('redaction');
  expect(()=>act('upload',r,{redacted:true},desk)).toThrow('eligible');
  act('upload',r,{redacted:true});
  expect(()=>imageFor(reg,r,desk)).toThrow('No ID');
  expect(imageFor(reg,h,desk)).toBe(r);
  expect(()=>imageFor(reg,{id:h.id,version:h.version-1},desk)).toThrow('record changed');
  act('view',h,{},desk);
  reg.feed=feed(reg,source,later,0);
  expect(reg.history.filter(l=>l.action==='Redacted ID opened')).toMatchObject([{id:r.id,alertId:h.id}]);
  for(const user of [desk,gm]){
   const views=board(reg,user,source,[]).history.filter(l=>l.action==='Redacted ID opened');
   expect(views).toMatchObject([{id:user.manage?r.id:h.id}]);
  }
  act('match',h,{},desk);act('ack',h);act('removeImage',r,{reason});
  expect(h).toMatchObject({confirmed:false,tone:'red',response:'UNSURE'});expect(h.ack).toBeUndefined();
  expect(()=>imageFor(reg,h,desk)).toThrow('No ID');
 });
});

describe('Manager arrival flags',()=>{
 it('starts matching immediately on a private name-only flag, then escalates uncertainty without confirming identity',()=>{
  const entry=act('flag',undefined,{name:person.name,reason});
  const flag=reg.reviews[0];
  expect(flag).toMatchObject({id:entry.id,state:'REVIEW',birthDate:null,owner:gm.id});
  expect(reg.history[0]).toMatchObject({actor:gm.id,reason,id:entry.id,action:'Arrival flag activated'});
  expect(feed(reg,source,at,0)).toMatchObject({active:1,pending:0,alerts:[]});
  source.today='2027-03-01';source.fresh=false;
  const check=act('check',undefined,{name:'Example Be',birthDate:person.birthDate},desk);
  const h=reg.holds[0];
  expect(h).toMatchObject({id:check.id,basis:'NAME',tone:'amber',confirmed:false,arrived:true,stage:'MANUAL'});
  expect(()=>act('uphold',h,{reason})).toThrow('Confirm the identity');
  act('unsure',h,{},desk);
  expect(h).toMatchObject({tone:'red',confirmed:false,response:'UNSURE'});
  expect(()=>act('uphold',h,{reason})).toThrow('Confirm the identity');
  act('clear',h,{reason});
  expect(feed(reg,source,later,0)).toMatchObject({active:1,pending:0,alerts:[]});
  source.today='2027-03-02';
  act('check',undefined,{name:person.name},desk);
  expect(feed(reg,source,later,0).alerts).toMatchObject([{tone:'amber',confirmed:false}]);
 });
 it('rejects invalid names, unsafe notes, fabricated linkage, and attempts to turn a flag into a denial',()=>{
  for(const other of [{name:'--'},{birthDate:'2026-02-31'},{birthDate:'2027-02-01'},{reason:'Passport 123456789'},{policy:'DENY'},{caseId:referral.id},{key:'tampered'},{reservationID:'booking'}]){
   expect(()=>act('flag',undefined,{name:person.name,reason,...other})).toThrow();
  }
  expect(reg.history).toHaveLength(0);expect(reg.reviews).toHaveLength(0);
 });
 it('guards pending and active records while keeping distinct people with different birth dates separate',()=>{
  request();
  for(const data of [{},{birthDate:person.birthDate}]){
   expect(()=>act('flag',undefined,{name:'  EXAMPLE - Be ',reason,...data})).toThrow('already exists');
  }
  act('flag',undefined,{name:person.name,birthDate:'1985-01-03',reason});
  expect(reg.reviews.map(r=>r.state)).toEqual(['PENDING','REVIEW']);
  act('revoke',reg.reviews[1],{reason});
  act('flag',undefined,{name:person.name,birthDate:'1985-01-03',reason});
  expect(reg.reviews.map(r=>r.state)).toEqual(['PENDING','REVOKED','REVIEW']);
 });
});

describe('Staff recognition and managed removal',()=>{
 const name='Presented Name';
 const report={name,savedName:'  Example BE ',reason:'Recognized at reception'};
 const recognize=(data:Input={})=>act('recognize',undefined,{...report,...data},desk);
 function flag(){
  source.people=[];
  act('flag',undefined,{name:person.name,reason});
  return reg.reviews.at(-1)!;
 }
 it('opens one red private hold under the presented name without adding an alias or confirming identity',()=>{
  const entry=flag();
  act('upload',entry,{redacted:true});
  const result=recognize({reservationID:'visit',inHouse:true});
  reconcile(reg,source,later);
  const h=reg.holds[0];
  expect(h).toMatchObject({name,id:result.id,reviewId:entry.id,stage:'MANUAL',basis:'STAFF',reservationID:'visit',
   arrived:true,tone:'red',reportedInHouse:true,confirmed:false,policy:'REVIEW'});
  expect(h.ended).toBeUndefined();expect(h.response).toBeUndefined();
  expect(reg.reviews).toMatchObject([{name:person.name,state:'REVIEW'}]);
  expect(reg.history.at(-1)).toMatchObject({actor:desk.id,reason:report.reason,id:h.id});
  expect(imageFor(reg,h,desk)).toBe(entry);act('view',h,{},desk);
  expect(reg.history.at(-1)).toMatchObject({action:'Redacted ID opened',alertId:h.id});
  reg.feed=feed(reg,source,later,0);
  expect(reg.feed.alerts).toMatchObject([{stage:'IN_HOUSE',tone:'red'}]);
  for(const secret of [person.name,name,'visit',entry.id,report.reason,'reportedInHouse'])expect(JSON.stringify(reg.feed)).not.toContain(secret);
  const privateView=board(reg,desk,source,[]);
  expect(privateView.alerts).toMatchObject([{name,savedName:person.name,hasImage:true,stage:'MANUAL',reportedInHouse:true}]);
  expect(JSON.stringify(privateView)).not.toContain(report.reason);
  act('ack',h);expect(recognize({reservationID:'visit',inHouse:true}).id).toBe(h.id);
  expect(h.ack?.by).toBe(gm.displayName);
  act('different',h,{},desk);expect(h.ended).toBeUndefined();
  act('clear',h,{reason});expect(()=>recognize({reservationID:'visit'})).toThrow('decision');
  expect(reg.holds).toHaveLength(1);
 });
 it('never guesses a record, exposes candidates, or trusts an asserted policy or profile',()=>{
  expect(()=>recognize()).toThrow('contact the duty manager');
  const pending=request();
  expect(()=>recognize()).toThrow('contact the duty manager');
  act('decline',pending,{reason});
  for(const birthDate of ['1985-01-03','1986-01-03'])act('flag',undefined,{name:person.name,birthDate,reason});
  expect(()=>recognize({id:reg.reviews[1].id})).toThrow('contact the duty manager');
  expect(reg.holds).toHaveLength(0);
  act('revoke',reg.reviews[2],{reason});
  for(const fields of [{savedName:'Example'},{name:'-'},{inHouse:'true'},{reason:''},{reason:'passport 123456789'}]){
   expect(()=>recognize(fields)).toThrow();
  }
  expect(reg.holds).toHaveLength(0);
  recognize({policy:'DENY',guestID:person.guestID,confirmed:true});
  expect(reg.holds[0]).toMatchObject({policy:'REVIEW',confirmed:false,basis:'STAFF'});
  expect(reg.holds[0].member).toBeUndefined();
 });
 it('honors expiry and revocation without promoting the presented name into a permanent rule',()=>{
  const entry=flag();recognize();const h=reg.holds[0];
  act('renew',entry,{reviewOn:'2027-01-01',expiresOn:'2027-01-02',reason});
  source.today='2027-01-02';reconcile(reg,source,later);
  expect(h.ended).toBe('ENDED');expect(()=>recognize()).toThrow('contact the duty manager');
  const next=flag();recognize();act('revoke',next,{reason});reconcile(reg,source,later);
  expect(feed(reg,source,later,0).alerts).toHaveLength(0);
 });
 it('reuses a stable profile match under a different name and never treats it as an automatic refusal',()=>{
  const h=active({name});
  expect(h).toMatchObject({basis:'PROFILE',tone:'red',confirmed:false,name});
  expect(h.response).toBeUndefined();
  expect(recognize({reservationID:person.reservationID}).id).toBe(h.id);
  expect(h).toMatchObject({basis:'PROFILE',arrived:true,confirmed:false});
  expect(reg.holds).toHaveLength(1);
  act('match',h,{},desk);act('uphold',h,{reason});
  expect(()=>recognize({reservationID:person.reservationID})).toThrow('already decided');
  act('handled',h,{reason});expect(h.result).toBe('Restriction handled');
 });
 it('requires physical arrival, identity confirmation, a manager and a reason, then records start and outcome separately',()=>{
  flag();recognize();const h=reg.holds[0];
  expect(()=>act('remove',h,{reason})).toThrow('identity first');
  act('match',h,{},desk);
  expect(()=>act('remove',h,{reason},desk)).toThrow('Management');
  expect(()=>act('remove',h)).toThrow();
  act('remove',h,{reason});
  expect(h).toMatchObject({removalStarted:true,response:'UPHELD',ack:{by:gm.displayName}});
  expect(h.ended).toBeUndefined();expect(feed(reg,source,later,0).alerts).toHaveLength(1);
  expect(()=>act('remove',h,{reason})).toThrow();
  expect(()=>act('handled',h,{reason},desk)).toThrow('Management');
  act('handled',h,{reason:'Guest left voluntarily'});
  expect(h.ended).toBe('DECIDED');expect(h.result).toBe('Removal outcome recorded');
  expect(reg.history.slice(-2)).toMatchObject([
   {actor:gm.id,action:'Removal started · record the outcome',reason},
   {actor:gm.id,action:'Removal outcome recorded',reason:'Guest left voluntarily'},
  ]);
  expect(reg.reviews[0].state).toBe('REVIEW');
  expect(()=>recognize()).toThrow('decision');
 });
 it('blocks pre-arrival removal and invalidates removal state on a new check-in or withdrawn ID',()=>{
  const h=active(),review=reg.reviews[0];
  act('match',h,{},desk);
  expect(()=>act('remove',h,{reason})).toThrow('arrived first');
  act('arrived',h,{},desk);act('remove',h,{reason});
  source.people[0].inHouse=true;reconcile(reg,source,later);
  expect(h.removalStarted).toBeUndefined();expect(h.confirmed).toBe(false);
  act('upload',review,{redacted:true});act('match',h,{},desk);act('remove',h,{reason});
  act('removeImage',review,{reason});
  expect(h.removalStarted).toBeUndefined();expect(h.confirmed).toBe(false);
  expect(()=>act('handled',h,{reason})).toThrow('restriction first');
 });
});
