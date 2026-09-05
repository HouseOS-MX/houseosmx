import {defineConfig,devices} from "@playwright/test";

export default defineConfig({
  testDir:"./e2e",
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
