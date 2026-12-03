import type {PGlite} from '@electric-sql/pglite';
import {rpc} from './manual-signals-fixture';
/** Isolated PostgREST-shaped transport over real local PostgreSQL execution. No providers. */
export async function fixtureRest(db:PGlite,input:string|URL|Request,init?:RequestInit){
 const u=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
 if(u.origin!=='http://manual-signals.invalid')throw Error('External network is forbidden in the isolated signal fixture.');
 try{
  const table=u.pathname.split('/').pop()!;
  if(u.pathname.endsWith('/rpc/houseos_operate_manual_signal')){const b=JSON.parse(String(init?.body));return Response.json(await rpc(db,b.p_command,b.p_actor,b.p_property_id));}
  if(['houseos_sense_devices','houseos_sense_observations','houseos_music_detections','houseos_requirements'].includes(table))return Response.json([]);
  if(!['houseos_signals','houseos_standards','houseos_operational_events'].includes(table))throw Error('Unexpected fixture table');
  const conditions:string[]=[],params:unknown[]=[];
  for(const[k,v]of u.searchParams){if(k==='or'&&v==='(domain.is.null,domain.neq.HOUSEKEEPING,polarity.eq.STRENGTH)'){conditions.push("(domain is null or domain <> 'HOUSEKEEPING' or polarity = 'STRENGTH')");continue;}if(['select','order','limit','offset'].includes(k))continue;if(!['property_id','signal_key','status','id','entity_type','entity_id','event_type'].includes(k))throw Error('Unexpected fixture filter');if(v.startsWith('eq.')){params.push(v.slice(3));conditions.push(k+'=$'+params.length);}else if(v.startsWith('like.')){params.push(v.slice(5).replaceAll('*','%'));conditions.push(k+' like $'+params.length);}else if(v.startsWith('in.(')){const values=v.slice(4,-1).split(',');conditions.push(k+' in ('+values.map(x=>{params.push(x);return '$'+params.length;}).join(',')+')');}else throw Error('Unexpected fixture comparison');}
  const order=(u.searchParams.get('order')||'id.asc').split(',').map(p=>{if(!/^(id|created_at|detected_at|occurred_at|domain|title)\.(asc|desc)$/.test(p))throw Error('Unexpected ordering');return p.replace('.',' ');}).join(',');
  const limit=Math.min(1000,Math.max(1,Number(u.searchParams.get('limit')||1000))),offset=Math.max(0,Number(u.searchParams.get('offset')||0));
  const result=await db.query('select * from public.'+table+(conditions.length?' where '+conditions.join(' and '):'')+' order by '+order+' limit '+limit+' offset '+offset,params);
  return Response.json(result.rows);
 }catch(e){const error=e as Error&{code?:string};return Response.json({code:error.code||'XX000',message:error.message},{status:400});}
}
