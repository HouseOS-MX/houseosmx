-- Guarded disablement only. Roll back the matching UI/application first.
-- Keep every existing and new history entry/receipt and all work/source records.
begin;
set local lock_timeout='2s';set local statement_timeout='15s';
do $$begin
 if md5((select prosrc from pg_proc where oid='public.houseos_owner_attention_versions(uuid,text,uuid[])'::regprocedure)) is distinct from '06e21c88f5da7ce8e5abe1bec5df0f1d'
 or md5((select prosrc from pg_proc where oid='public.houseos_preview_owner_attention(uuid,text,jsonb,text)'::regprocedure)) is distinct from '7af31ee643b88527d3f2260557d654ad'
 or md5((select prosrc from pg_proc where oid='public.houseos_record_owner_attention(uuid,text,jsonb,uuid,text,text)'::regprocedure)) is distinct from '5e307206e54c36b25563f8921d5c09f8'
 or md5((select prosrc from pg_proc where oid='public.houseos_read_owner_attention_receipt(uuid,text,uuid)'::regprocedure)) is distinct from 'ee3bde7db05c5df8cd8abe231792df71' then raise exception 'Owner review changed; inspect before rollback';end if;
end$$;
revoke execute on function public.houseos_owner_attention_versions(uuid,text,uuid[]),public.houseos_preview_owner_attention(uuid,text,jsonb,text),public.houseos_record_owner_attention(uuid,text,jsonb,uuid,text,text),public.houseos_read_owner_attention_receipt(uuid,text,uuid) from service_role;
commit;
