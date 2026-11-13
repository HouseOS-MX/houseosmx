import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
let db:PGlite;
const property='8335835769864192',accounting=`accounting-expenses:${property}`,purchase=`bar-purchases:${property}:2026-11`;
beforeAll(async()=>{db=new PGlite();await db.exec(`create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);create table houseos_operational_events(id uuid primary key,occurred_at timestamptz,property_id text,event_type text,source text,source_ref text,entity_type text,entity_id text,requirement_id uuid,person_id text,actor text,correlation_id text,payload_json jsonb);`);await db.exec(readFileSync('tests/fixtures/house-transport/baseline-commit.sql','utf8'));},30000);
afterAll(async()=>await db?.close());
it('uses the released Postgres transaction to commit Accounting, owning purchase and actor audit together; conflicts and audit failures cannot partially save',async()=>{
 const audit={id:randomUUID(),occurredAt:'2026-11-13T18:00:00Z',propertyId:property,eventType:'ACCOUNTING_SAVE',source:'HOUSE_OS',entityType:'ACCOUNTING_EXPENSE',entityId:'synthetic-expense',actor:'Synthetic existing Money user',payload:{actorId:'synthetic-user',reason:'Synthetic correction'}};
 const write=(revision:number,amount:number)=>[{scope:accounting,expectedRevision:revision,state:{amount}},{scope:purchase,expectedRevision:revision,state:{amount}}];
 const commit=(writes:unknown[],event:unknown)=>db.query<any>('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(writes),JSON.stringify([event]),audit.actor]);
 expect((await commit(write(0,100),audit)).rows[0].result.ok).toBe(true);
 const before=(await db.query('select scope,revision,state_json from houseos_shared_documents order by scope')).rows;
 expect((await commit(write(0,200),{...audit,id:randomUUID()})).rows[0].result.ok).toBe(false);
 await expect(commit(write(1,200),audit)).rejects.toThrow();
 expect((await db.query('select scope,revision,state_json from houseos_shared_documents order by scope')).rows).toEqual(before);
 expect((await db.query('select actor,payload_json from houseos_operational_events')).rows).toMatchObject([{actor:audit.actor,payload_json:{actorId:'synthetic-user',reason:'Synthetic correction'}}]);
});
