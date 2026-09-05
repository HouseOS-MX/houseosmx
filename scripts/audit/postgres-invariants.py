#!/usr/bin/env python3
"""Only against a disposable CI Postgres database. Never targets a hosted URL."""
import concurrent.futures,json,os,subprocess
if os.environ.get('HOUSEOS_DISPOSABLE_POSTGRES')!='1':
    raise SystemExit('Refusing to run without disposable-database declaration.')
if os.environ.get('PGHOST') not in ('localhost','127.0.0.1'):
    raise SystemExit('Only a local disposable database is allowed.')
def sql(command):
    p=subprocess.run(['psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',command],capture_output=True,text=True)
    if p.returncode: raise RuntimeError(p.stderr)
    return p.stdout.strip()
# Collision on a never-before-created scope must not report two successful writes.
for i in range(20):
    def writer(actor):
        return json.loads(sql(f"select public.houseos_save_shared_document('test-race-{i}',jsonb_build_object('actor','{actor}'),0,'{actor}');"))
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        result=list(pool.map(writer,['A','B']))
    assert sum(x['ok'] for x in result)==1,result
    assert sql(f"select revision from public.houseos_shared_documents where scope='test-race-{i}'")=='1'
    loser=next(x for x in result if not x['ok']);assert loser['current']['revision']==1
# Same provenance key cannot replace permanent identity or age.
uid1='11111111-1111-4111-8111-111111111111';uid2='22222222-2222-4222-8222-222222222222'
columns='id,requirement_key,property_id,source,source_ref,subject_type,subject_id,observation,required_outcome,priority,status,owner_function,policy_json,created_at,updated_at'
values=lambda uid,at:f"'{uid}','test-key','p1','SYSTEM','ref','HOUSE','house','observation','outcome','NORMAL','OPEN','Management','{{}}','{at}','{at}'"
sql(f"insert into public.houseos_requirements({columns}) values({values(uid1,'2026-09-05T10:00:00Z')});")
sql(f"insert into public.houseos_requirements({columns}) values({values(uid2,'2026-09-05T11:00:00Z')}) on conflict(requirement_key) do update set id=excluded.id,created_at=excluded.created_at,updated_at=excluded.updated_at;")
assert sql("select id::text from public.houseos_requirements where requirement_key='test-key'")==uid1
assert sql("select created_at='2026-09-05T10:00:00Z'::timestamptz from public.houseos_requirements where requirement_key='test-key'")=='t'
try: sql("update public.houseos_requirements set property_id='p2' where requirement_key='test-key'")
except RuntimeError: pass
else: raise AssertionError('Immutable provenance changed')
for role in ['anon','authenticated']:
    for query in ["select * from public.houseos_shared_documents", "select public.houseos_save_shared_document('forbidden','{}',0,'forged')"]:
        try: sql(f'set role {role}; {query};')
        except RuntimeError: pass
        else: raise AssertionError(f'{role} gained forbidden SQL access')
result=json.loads(sql("set role service_role; select public.houseos_save_shared_document('allowed','{}',0,'service');"))
assert result['ok']
print('PASS: 20 concurrent first-write races; canonical identity/age; immutable provenance; anon/authenticated denial; service-role success.')
