import config from './playwright.config.mjs';

// Each Playwright process starts with its own disposable SQLite database.
// Share the compiled app only. Never share a server or a results directory.
const current = Number(process.env.HOUSEOS_BROWSER_GROUP);
if (![1, 2].includes(current)) throw Error('Expected browser group 1 or 2');
const port = 3000 + current - 1;
const baseURL = 'http://127.0.0.1:' + port;
export default {
  ...config,
  shard: {current, total: 2},
  outputDir: 'test-results/group-' + current,
  use: {...config.use, baseURL},
  webServer: {
    ...config.webServer,
    command: 'node node_modules/next/dist/bin/next start -H 127.0.0.1 -p ' + port,
    url: baseURL + '/api/health',
  },
};
