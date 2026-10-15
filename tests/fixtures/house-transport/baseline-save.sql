CREATE OR REPLACE FUNCTION public.houseos_save_shared_document(p_scope text, p_state jsonb, p_expected_revision bigint, p_updated_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare result jsonb;
begin
 result:=public.houseos_commit_shared_documents(jsonb_build_array(jsonb_build_object('scope',p_scope,'state',p_state,'expectedRevision',p_expected_revision)),'[]'::jsonb,p_updated_by);
 if not (result->>'ok')::boolean then return jsonb_build_object('ok',false,'current',result->'current'); end if;
 return jsonb_build_object('ok',true,'document',result->'documents'->0);
end;$function$
