import {defineConfig,devices} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
if(process.env.VERCEL_ENV||process.env.VERCEL||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY)throw Error('Synthetic local browser tests only');
if(process.env.HOUSEOS_DB_PATH&&!basename(dirname(process.env.HOUSEOS_DB_PATH)).startsWith('houseos-login-e2e-'))throw Error('Dedicated synthetic browser database required');
process.env.HOUSEOS_DB_PATH ||= join(mkdtempSync(join(tmpdir(),'houseos-login-e2e-')),'synthetic.sqlite');
export default defineConfig({testDir:'./e2e',testMatch:'login-security.spec.mjs',workers:1,retries:0,timeout:60_000,reporter:'line',use:{baseURL:'http://127.0.0.1:3249',trace:'retain-on-failure'},webServer:{command:'npm run start -- -p 3249',url:'http://127.0.0.1:3249/api/health',reuseExistingServer:false,timeout:60_000,env:{...process.env,NODE_ENV:'production',HOUSEOS_E2E:'1'}},projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}]});
