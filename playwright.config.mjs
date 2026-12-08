import {defineConfig,devices} from "@playwright/test";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";

// This runner is local-only. Never seed a hosted or managed database.
if(process.env.VERCEL_ENV||process.env.VERCEL||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error("Browser CI requires local synthetic storage.");
// Playwright evaluates this file again in workers. Keep the controller's exact
// disposable database instead of silently separating workers from the server.
if(process.env.HOUSEOS_DB_PATH&&(!basename(dirname(process.env.HOUSEOS_DB_PATH)).startsWith("houseos-e2e-")||resolve(dirname(dirname(process.env.HOUSEOS_DB_PATH)))!==resolve(tmpdir())))throw new Error("Browser CI requires its dedicated temporary database.");
process.env.HOUSEOS_DB_PATH ||= join(mkdtempSync(join(tmpdir(),"houseos-e2e-")),"houseos.sqlite");

export default defineConfig({
  testDir:"./e2e",
  // This scenario mutates login credentials/limits and has its own isolated
  // runner/database. CI runs that config separately; it is not omitted.
  testIgnore:["login-security.spec.mjs","zz-house-transport.spec.mjs","house-manager-day.spec.mjs"],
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
