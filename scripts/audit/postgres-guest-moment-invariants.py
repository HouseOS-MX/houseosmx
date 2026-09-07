#!/usr/bin/env python3
"""Failure and concurrency checks against disposable CI Postgres only."""
import concurrent.futures, json, os, subprocess, uuid
if os.environ.get('HOUSEOS_DISPOSABLE_POSTGRES') != '1' or os.environ.get('PGHOST') not in ('127.0.0.1','localhost') or os.environ.get('PGDATABASE') != 'houseos_audit':
    raise SystemExit('Only the disposable CI database is allowed.')
def sql(command):
    p=subprocess.run(['psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',command],capture_output=True,text=True)
    if p.returncode: raise RuntimeError(p.stderr)
    return p.stdout.strip()
def literal(value): return "'"+json.dumps(value).replace("'","''")+"'::jsonb"
def commit(writes, requirements, events=None, role='service_role'):
    return json.loads(sql(f"set role {role}; select public.houseos_commit_guest_moment_operation({literal(writes)},{literal(events or [])},'CI auditor',{literal(requirements)})"))
def write(scope, revision, value): return {'scope':scope,'expectedRevision':revision,'state':value}
def requirement(key):
    return {'id':str(uuid.uuid4()),'requirement_key':key,'property_id':'8335835769864192','source':'GUEST','source_ref':key,'subject_type':'RESERVATION','subject_id':'synthetic','observation':'Synthetic only','required_outcome':'Synthetic outcome','priority':'NORMAL','status':'OPEN','owner_function':'Front Desk','policy_json':{},'evidence_ids':[],'related_requirement_ids':[],'created_at':'2026-09-06T07:00:00Z','updated_at':'2026-09-06T07:00:00Z'}
def read_requirement(key): return json.loads(sql("select to_jsonb(r) from public.houseos_requirements r where requirement_key='"+key+"'"))
def snapshot(): return sql("select jsonb_build_object('docs',(select jsonb_agg(to_jsonb(t) order by scope) from public.houseos_shared_documents t),'requirements',(select jsonb_agg(to_jsonb(t) order by id) from public.houseos_requirements t),'events',(select jsonb_agg(to_jsonb(t) order by id) from public.houseos_operational_events t))")
r=requirement('gm-atomic-test')
events=[{'id':str(uuid.uuid4()),'occurredAt':'2026-09-06T07:00:00Z','propertyId':'8335835769864192','eventType':'CI_GM_PLAN','source':'CI','entityType':'RESERVATION','entityId':'synthetic','actor':'CI auditor','payload':{}}]
assert commit([write('gm-atomic-doc',0,{'status':'AUTHORIZED'})],[{'key':r['requirement_key'],'expected':None,'state':r}],events)['ok']
current=read_requirement(r['requirement_key'])
assert current['id']==r['id']
before=snapshot()
# A requirement insert failure occurs AFTER the nested document/event commit.
bad=requirement('gm-invalid'); bad['observation']=None
try: commit([write('gm-atomic-doc',1,{'status':'CHANGED'})],[{'key':'gm-invalid','expected':None,'state':bad}])
except RuntimeError: pass
else: raise AssertionError('Required-column failure was not raised')
assert snapshot()==before,'Requirement failure leaked documents or history'
# Duplicate semantic event rejects everything.
try: commit([write('gm-atomic-doc',1,{'status':'CHANGED'})],[{'key':r['requirement_key'],'expected':current,'state':{**current,'status':'VERIFIED'}}],events)
except RuntimeError: pass
else: raise AssertionError('Duplicate event accepted')
assert snapshot()==before,'Event failure leaked state'
# Stale requirement reads, even read-only dependencies, reject document changes.
assert not commit([write('gm-atomic-doc',1,{})],[{'key':r['requirement_key'],'expected':{**current,'status':'CANCELLED'}}])['ok']
assert snapshot()==before
assert not commit([write('gm-atomic-doc',0,{})],[{'key':r['requirement_key'],'expected':current,'state':{**current,'status':'VERIFIED'}}])['ok']
assert snapshot()==before
for role in ['anon','authenticated']:
    try: commit([write('gm-forbidden',0,{})],[],role=role)
    except RuntimeError: pass
    else: raise AssertionError(role+' gained operation authority')
# Different document scopes still compete on a shared requirement dependency.
def writer(n): return commit([write('gm-race-'+str(n),0,{})],[{'key':r['requirement_key'],'expected':current,'state':{**current,'observation':'writer '+str(n)}}])
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool: results=list(pool.map(writer,[1,2]))
assert sum(x['ok'] for x in results)==1,results
assert sql("select count(*) from public.houseos_shared_documents where scope like 'gm-race-%'")=='1'
print('PASS: complete operation; late requirement failure rollback; semantic-event rollback; stale document/requirement rejection; concurrent requirement conflict; anon/authenticated denial; service-role success.')

