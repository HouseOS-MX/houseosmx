import {test as base,expect} from "@playwright/test";
import {DatabaseSync} from "node:sqlite";
import {tmpdir} from "node:os";
import path from "node:path";

// Independent UI scenarios share one disposable local DB, but must not consume
// each other's login budget. The limiter remains enabled throughout each test.
export const test=base.extend({
 isolatedLoginBudget:[async({},use)=>{
  const file=path.resolve(process.env.HOUSEOS_DB_PATH||"");
  const relative=path.relative(path.resolve(tmpdir()),file);
  if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||relative.startsWith("..")||path.isAbsolute(relative)||!path.basename(path.dirname(file)).startsWith("houseos-e2e-")||path.basename(file)!=="houseos.sqlite")throw Error("Refusing non-task browser storage");
  const db=new DatabaseSync(file);
  try{if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='login_attempt_buckets'").get())db.exec("DELETE FROM login_attempt_buckets");}finally{db.close();}
  await use();
 },{auto:true}],
});
export {expect};
