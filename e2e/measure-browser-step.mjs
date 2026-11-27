import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

// Fixed cold-browser observations on release #535. Include the standard
// workspace and all other JavaScript actually loaded by the usable screen,
// even when the build manifest puts that code in a separate async chunk.
const decodedBytesOn535 = { Brief: 1098303, Schedule: 982569 };

export async function checkUsableScreenBytes(page, screen) {
  const baseline = decodedBytesOn535[screen];
  if (!baseline) throw new Error('Unknown screen budget');
  const bytes = await page.evaluate(() => {
    const assets = new Map();
    for (const entry of performance.getEntriesByType('resource')) {
      const url = new URL(entry.name);
      if (url.origin !== location.origin || !url.pathname.startsWith('/_next/static/') || !url.pathname.endsWith('.js')) continue;
      assets.set(url.pathname, Math.max(assets.get(url.pathname) ?? 0, entry.decodedBodySize));
    }
    if (!assets.size || [...assets.values()].some(size => !size)) throw new Error('Incomplete browser JavaScript measurement');
    return [...assets.values()].reduce((total, size) => total + size, 0);
  });
  const limit = Math.ceil(baseline * 1.05);
  const line = screen + ' usable in Chromium · ' + bytes + ' decoded JavaScript bytes · limit ' + limit;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + line + '\n');
  if (bytes > limit) throw new Error(line);
}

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
