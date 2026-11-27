import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

// Wrap an existing operator action AND its visible/confirmed-state assertion.
// Each result is one local-server Chromium observation. Use the deterministic
// workload checks for regression gates; hosted runner timings vary.
export async function measureBrowserStep(label, action) {
  const start = performance.now();
  let outcome = 'failed';
  try {
    const result = await action();
    outcome = 'passed';
    return result;
  } finally {
    const ms = Math.round(performance.now() - start);
    const line = `Compiled Chromium · ${label} · ${ms} ms · ${outcome}`;
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + line + '\n');
    }
  }
}
