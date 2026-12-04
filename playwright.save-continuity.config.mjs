import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';
const port = Number(process.env.HOUSEOS_REHEARSAL_PORT || 3000);
const baseURL = 'http://127.0.0.1:' + port;

export default defineConfig({
  ...base,
  ...(process.env.HOUSEOS_DRAFT_SWEEP==='1'?{testDir:'./scripts/save-continuity',testMatch:'draft-sweep.spec.mjs'}:{}),
  ...(process.env.HOUSEOS_INTERRUPTED_SAVES==='1'?{testDir:'./scripts/save-continuity',testMatch:'interrupted-save.spec.mjs'}:{}),
  ...(process.env.HOUSEOS_PHYSICAL_REHEARSAL==='1'?{testDir:'./scripts/save-continuity',testMatch:'physical-save.spec.mjs'}:{}),
  ...(process.env.HOUSEOS_FORM_DISCOVERY==='1'?{testDir:'./scripts/save-continuity',testMatch:'form-discovery.spec.mjs'}:{}),
  ...(process.env.HOUSEOS_LOCAL_FORM_INVENTORY?{testDir:'./scripts/save-continuity',testMatch:'discovered-drafts.spec.mjs'}:{}),
  ...(process.env.HOUSEOS_NAMED_DRAFTS==='1'?{testDir:'./scripts/save-continuity',testMatch:'named-drafts.spec.mjs'}:{}),
  use:{
    ...base.use,
    baseURL,
    launchOptions: process.env.HOUSEOS_TEST_CHROMIUM ? {executablePath:process.env.HOUSEOS_TEST_CHROMIUM} : {},
  },
  webServer:{
    ...base.webServer,
    url: baseURL + '/api/health',
    command:'node scripts/save-continuity/two-version-server.mjs',
    timeout:90000,
  },
});
