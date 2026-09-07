"""Full pg_dump/pg_restore rehearsal of the disposable CI database, never hosted data."""
import hashlib, json, os, pathlib, subprocess, tempfile

assert os.environ.get("HOUSEOS_DISPOSABLE_POSTGRES") == "1"
assert os.environ.get("PGHOST") in ("127.0.0.1", "localhost")
assert os.environ.get("PGDATABASE") == "houseos_audit"
container = os.environ["HOUSEOS_PG_CONTAINER"]
assert container and all(c.isalnum() or c in "-_" for c in container)
target = "houseos_restore_rehearsal"
def sql(query, database="houseos_audit"):
    result = subprocess.run(["psql", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", database, "-c", query], check=True, text=True, capture_output=True)
    return result.stdout.strip()
def fingerprint(database):
    tables = sql("select tablename from pg_tables where schemaname='public' order by tablename", database).splitlines()
    data = {}
    for table in tables:
        assert table.replace("_", "").isalnum()
        data[table] = sql('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\'::jsonb)::text from public."' + table + '" t', database)
    data["functions"] = sql("select coalesce(jsonb_agg(jsonb_build_array(p.proname,pg_get_functiondef(p.oid),p.proacl::text) order by p.proname,p.oid::regprocedure::text),'[]'::jsonb) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'", database)
    data["tables_security"] = sql("select coalesce(jsonb_agg(jsonb_build_array(c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text) order by c.relname),'[]'::jsonb) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'", database)
    data["indexes"] = sql("select coalesce(jsonb_agg(indexdef order by indexname),'[]'::jsonb) from pg_indexes where schemaname='public'", database)
    data["constraints"] = sql("select coalesce(jsonb_agg(jsonb_build_array(c.conname,pg_get_constraintdef(c.oid)) order by c.conname),'[]'::jsonb) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public'", database)
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()

sql("""select public.houseos_commit_shared_documents(
 '[{"scope":"audit-full-restore","expectedRevision":0,"state":{"synthetic":true,"marker":"RESTORE-BASELINE"}}]'::jsonb,
 '[{"id":"aaaaaaaa-0000-4000-8000-000000000001","occurredAt":"2026-09-06T00:00:00Z","propertyId":"test","eventType":"RESTORE_BASELINE","source":"AUDIT","entityType":"TEST","entityId":"restore","actor":"CI","payload":{}}]'::jsonb,
 'CI restore rehearsal');""")
before = fingerprint("houseos_audit")
sql("CREATE DATABASE " + target)
with tempfile.TemporaryDirectory() as folder:
    dump = pathlib.Path(folder) / "disposable.dump"
    with dump.open("wb") as output:
        subprocess.run(["docker", "exec", container, "pg_dump", "-U", "postgres", "-d", "houseos_audit", "--format=custom"], stdout=output, check=True)
    with dump.open("rb") as source:
        subprocess.run(["docker", "exec", "-i", container, "pg_restore", "-U", "postgres", "-d", target, "--exit-on-error"], stdin=source, check=True)
    restored = fingerprint(target)
    assert before == restored, (before, restored)
    assert sql("select state_json->>'marker' from public.houseos_shared_documents where scope='audit-full-restore'", target) == "RESTORE-BASELINE"
    assert sql("select has_function_privilege('anon','public.houseos_commit_shared_documents(jsonb,jsonb,text)','EXECUTE')", target) == "f"
    sql("""begin;
    select public.houseos_commit_shared_documents(
      '[{"scope":"audit-full-restore","expectedRevision":1,"state":{"synthetic":true,"marker":"RESTORE-VALIDATED"}}]'::jsonb,'[]'::jsonb,'CI restored database');
    rollback;""", target)
    assert fingerprint(target) == restored
    print(json.dumps({"result":"PASS","scope":"full disposable CI database; not hosted Supabase PITR","baseline_sha256":before,"restored_sha256":restored,"dump_bytes":dump.stat().st_size,"transaction_after_restore":"PASS","privileges":"PASS"}, indent=2))
sql("DROP DATABASE " + target)
