import {defineConfig,devices} from "@playwright/test";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,relative,isAbsolute,basename,dirname} from "node:path";

// This runner is local-only. Never seed a hosted or managed database.
if(process.env.VERCEL||process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL)throw new Error("Browser CI requires local synthetic storage.");
// Workers re-evaluate this config. Preserve the parent's disposable test DB so
// scenario cleanup targets the same local database the test server actually uses.
process.env.HOUSEOS_E2E_RUN_DB ||= join(mkdtempSync(join(tmpdir(),"houseos-e2e-")),"houseos.sqlite");
const database=resolve(process.env.HOUSEOS_E2E_RUN_DB),withinTemp=relative(resolve(tmpdir()),database);
if(withinTemp.startsWith("..")||isAbsolute(withinTemp)||!basename(dirname(database)).startsWith("houseos-e2e-")||basename(database)!=="houseos.sqlite")throw new Error("Browser CI storage must be a disposable local database.");
process.env.HOUSEOS_DB_PATH=database;

export default defineConfig({
  metadata:{syntheticDatabasePath:database},
  testDir:"./e2e",
  globalSetup:"./e2e/canonical-source-setup.mjs",
  fullyParallel:false,
  workers:1,
  retries:0,
  timeout:60_000,
  expect:{timeout:10_000},
  reporter:"line",
  use:{baseURL:"http://127.0.0.1:3000",trace:"retain-on-failure"},
  webServer:{
    command:"npm run start -- -p 3000",
    url:"http://127.0.0.1:3000/api/health",
    reuseExistingServer:false,
    timeout:60_000,
    env:{...process.env,NODE_ENV:"production",HOUSEOS_E2E:"1"},
  },
  projects:[{name:"chromium",use:{...devices["Desktop Chrome"]}}],
});
