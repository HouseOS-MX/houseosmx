#!/usr/bin/env python3
"""Synthetic account race/revocation proof. Never use against a hosted database."""
import concurrent.futures,hashlib,json,os,subprocess,uuid,datetime
if os.environ.get('HOUSEOS_DISPOSABLE_POSTGRES')!='1' or os.environ.get('PGHOST') not in ('localhost','127.0.0.1'):
    raise SystemExit('Only explicitly disposable local PostgreSQL is supported.')
def sql(text):
    p=subprocess.run(['psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',text],capture_output=True,text=True)
    if p.returncode: raise RuntimeError(p.stderr)
    return p.stdout.strip()
def encoded(value): return json.dumps(value).replace("'","''")
def snapshot():
    return json.loads(sql("select coalesce(jsonb_agg(jsonb_build_object('id',id,'userCode',user_code,'displayName',display_name::text,'role',role,'active',active) order by id),'[]'::jsonb) from public.houseos_users"))
def revision(): return int(sql("select coalesce((select revision from public.houseos_shared_documents where scope='access'),0)"))
def command(mode,user,actor,expected=None,rev=None):
    at=datetime.datetime.now(datetime.timezone.utc).isoformat()
    return {'mode':mode,'actorId':actor,'actorName':'CI owner','expectedUsers':snapshot() if expected is None else expected,'expectedAccessRevision':revision() if rev is None else rev,'expectedToolsRevision':0,'user':user,'assignment':{'userId':user['id'],'permissions':'ROLE_DEFAULT','properties':'ALL','updatedAt':at,'updatedBy':'CI owner'},'pinSalt':'synthetic-salt','pinHash':'synthetic-hash','eventId':str(uuid.uuid4()),'at':at}
def invoke(value):
    return json.loads(sql(f"set role service_role; select public.houseos_commit_user_command('{encoded(value)}'::jsonb)"))
def user(code):
    return {'id':str(uuid.uuid4()),'userCode':code,'displayName':'CI user '+code,'role':'Owner','active':True,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
assert snapshot()==[], 'Disposable user schema must start empty'
a,b=user('01'),user('02')
candidates=[command('BOOTSTRAP',a,None,[],0),command('BOOTSTRAP',b,None,[],0)]
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool: outcomes=list(pool.map(invoke,candidates))
assert sum(x['ok'] for x in outcomes)==1,outcomes
assert len(snapshot())==1
owner=snapshot()[0];a=next(u for u in (a,b) if u['id']==owner['id'])
b=user('03');assert invoke(command('CREATE',b,a['id']))['ok']
# Two prevalidated demotions cannot both commit against the same authority snapshot.
state,rev=snapshot(),revision()
x=command('UPDATE',{**a,'role':'Reception'},b['id'],state,rev)
y=command('UPDATE',{**b,'role':'Reception'},a['id'],state,rev)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool: outcomes=list(pool.map(invoke,[x,y]))
assert sum(x['ok'] for x in outcomes)==1,outcomes
assert sum(u['role']=='Owner' for u in snapshot())==1
owner=next(u for u in snapshot() if u['role']=='Owner');target=next(u for u in snapshot() if u['id']!=owner['id'])
# A verified session may be inserted only while the observed credential is current.
expires=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=7)).isoformat()
def login(expected):
    token=hashlib.sha256(uuid.uuid4().bytes).hexdigest()
    return json.loads(sql(f"set role service_role; select public.houseos_create_verified_session('{target['id']}','{expected}','{uuid.uuid4()}','{token}','{expires}')"))
assert login('synthetic-hash')['ok']
assert int(sql(f"select count(*) from public.houseos_sessions where user_id='{target['id']}'"))==1
updated=command('UPDATE',target,owner['id']);updated['pinHash']='changed-hash'
assert invoke(updated)['ok']
assert int(sql(f"select count(*) from public.houseos_sessions where user_id='{target['id']}'"))==0
assert not login('synthetic-hash')['ok']
assert login('changed-hash')['ok']
# Semantic event failure must roll back identity, permission and session writes.
before=snapshot();rev=revision()
failed=command('UPDATE',{**target,'displayName':'must-roll-back'},owner['id']);failed['eventId']=updated['eventId']
try: invoke(failed)
except RuntimeError: pass
else: raise AssertionError('Duplicate semantic event should roll back the account transaction')
assert snapshot()==before and revision()==rev
assert int(sql(f"select count(*) from public.houseos_sessions where user_id='{target['id']}'"))==1
for role in ('anon','authenticated'):
    try: sql(f"set role {role}; select public.houseos_commit_user_command('{{}}')")
    except RuntimeError: pass
    else: raise AssertionError(f'{role} obtained account mutation authority')
print('PASS: concurrent bootstrap; authorization snapshot race; session revocation; old credential rejection; journal rollback; private account RPC.')
