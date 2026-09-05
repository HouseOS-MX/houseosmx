import {defineConfig,devices} from "@playwright/test";
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Tests never inherit a hosted database or integration secret. A fresh, isolated
// local SQLite file is the only persistence target for browser fixtures.
const environment={...process.env};
for(const key of Object.keys(environment))if(/SUPABASE|CLOUDBEDS|PARROT|VERCEL|CRON_SECRET|WHISTLE|HOUSEOS_BOOTSTRAP_TOKEN/.test(key))delete environment[key];
export default defineConfig({
 testDir:'./e2e',fullyParallel:false,workers:1,retries:0,timeout:90_000,
 expect:{timeout:10_000},reporter:[['line'],['json',{outputFile:'test-results/results.json'}]],
 use:{baseURL:'http://127.0.0.1:3000',trace:'retain-on-failure'},
 webServer:{command:'npm run start -- -p 3000',url:'http://127.0.0.1:3000/api/health',reuseExistingServer:false,timeout:60_000,
  env:{...environment,NODE_ENV:'production',HOUSEOS_E2E:'1',HOUSEOS_REQUIRE_MANAGED_DB:'false',HOUSEOS_DB_PATH:join(mkdtempSync(join(tmpdir(),'houseos-e2e-')),'test.sqlite'),SUPABASE_URL:'',NEXT_PUBLIC_SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',SUPABASE_SECRET_KEY:'',VERCEL:''}},
 projects:[{name:'chromium',use:{...devices['Desktop Chrome'],launchOptions:process.env.HOUSEOS_TEST_CHROMIUM?{executablePath:process.env.HOUSEOS_TEST_CHROMIUM}:{}}}],
});
