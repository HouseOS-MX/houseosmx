import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";

const base=readFileSync("database/migrations/0019_house_physics_learning_candidates.sql","utf8");
const hardening=readFileSync("database/migrations/0020_house_physics_learning_privilege_hardening.sql","utf8");
const sql=hardening.toLowerCase().replace(/\s+/g," ");
const executable=hardening.replace(/^--.*$/gm,"");
const helpers=[
 "houseos_validate_physics_learning_candidate",
 "houseos_guard_physics_learning_candidate_update",
 "houseos_physics_learning_no_delete",
 "houseos_append_physics_learning_candidate_event",
];

describe("Physics learning candidate privilege hardening",()=>{
 it("is an additive privilege-only migration over the existing D1 schema",()=>{
  expect(base).toContain("create table if not exists public.houseos_physics_learning_candidates");
  expect(hardening).not.toMatch(/create\s+table|drop\s+table|alter\s+table|create\s+trigger|drop\s+trigger|create\s+policy|disable\s+row\s+level\s+security/i);
 });

 it("rebuilds candidate privileges from zero and grants only server reads and writes",()=>{
  expect(sql).toContain("revoke all privileges on table public.houseos_physics_learning_candidates from public, anon, authenticated, service_role;");
  expect(sql).toContain("grant select, insert, update on table public.houseos_physics_learning_candidates to service_role;");
  expect(sql).not.toMatch(/grant[^;]*(delete|truncate)[^;]*houseos_physics_learning_candidates/);
 });

 it("makes the event table service-role read-only",()=>{
  expect(sql).toContain("revoke all privileges on table public.houseos_physics_learning_candidate_events from public, anon, authenticated, service_role;");
  expect(sql).toContain("grant select on table public.houseos_physics_learning_candidate_events to service_role;");
  expect(sql).not.toMatch(/grant[^;]*(insert|update|delete|truncate)[^;]*houseos_physics_learning_candidate_events/);
 });

 it("pins every D1 helper search path and removes direct RPC execution",()=>{
  for(const helper of helpers){
   expect(sql).toContain(`alter function public.${helper}() set search_path = '';`);
   expect(sql).toContain(`revoke all privileges on function public.${helper}() from public, anon, authenticated, service_role;`);
  }
  expect((sql.match(/set search_path = '';/g)||[])).toHaveLength(4);
 });

 it("retains the sole trigger-driven SECURITY DEFINER event append path",()=>{
  expect(base).toContain("returns trigger language plpgsql security definer set search_path = public");
  expect(base).toContain("after insert or update on public.houseos_physics_learning_candidates");
  expect(base).toContain("insert into public.houseos_physics_learning_candidate_events");
  expect(executable).not.toMatch(/security\s+(invoker|definer)|insert\s+into\s+public\.houseos_physics_learning_candidate_events/i);
 });

 it("preserves RLS, validation, lifecycle, deduplication and append-only triggers",()=>{
  expect(base).toContain("enable row level security");
  expect(base).toContain("houseos_physics_learning_open_candidate_idx");
  expect(base).toContain("Learning candidate evidence must be canonical and property-scoped");
  expect(base).toContain("Learning candidate lifecycle transition is invalid");
  expect(base).toContain("Learning candidates and events are append-only governance history");
  expect((base.match(/create trigger houseos_physics_learning_/g)||[])).toHaveLength(5);
 });
});
