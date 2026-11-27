import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

// Overview references use the smaller entry in the integrated b383f6ef build.
// Standard screens retain the published #535 reference, including the common
// workspace chunk they need up front to avoid a second download round trip.
// Fixed baselines prevent successive small increases from moving the limit.
// Five percent headroom accommodates compiler and chunk-layout variations.
const baselines = {
  '/operations/overview': 305762,
  '/operations/staff-overview': 286616,
  '/operations/events/[id]': 305162,
  '/tools/events': 306685,
  '/tools/schedule': 295556,
  '/operations/housekeeping': 293535,
  '/tools/people': 290625,
  '/tools/maintenance': 283189,
};

const build = resolve(process.argv[2] || '.next');
const { pages } = JSON.parse(readFileSync(resolve(build, 'app-build-manifest.json'), 'utf8'));
const compressedSizes = new Map();
const summary = [
  '### Initial JavaScript on everyday screens',
  '',
  '| Screen | Gzip bytes | Change from fixed reference | Limit | Result |',
  '| --- | ---: | ---: | ---: | --- |',
];
let exceeded = false;

for (const [route, baseline] of Object.entries(baselines)) {
  const segments = route.slice(1).split('/');
  const layouts = segments.map((_, index) => '/' + segments.slice(0, index + 1).join('/') + '/layout');
  const page = route + '/page';
  if (!pages['/layout']?.length || !pages[page]?.some(file => file.endsWith('.js'))) {
    throw new Error('Missing production entry for ' + route);
  }
  const entries = ['/layout', ...layouts, page];
  const assets = new Set(entries.flatMap(entry => pages[entry] ?? []).filter(file => file.endsWith('.js')));
  let bytes = 0;
  for (const file of assets) {
    if (!compressedSizes.has(file)) {
      compressedSizes.set(file, gzipSync(readFileSync(resolve(build, file))).byteLength);
    }
    bytes += compressedSizes.get(file);
  }
  const limit = Math.ceil(baseline * 1.05);
  const status = bytes > limit ? 'OVER BUDGET' : 'PASS';
  summary.push(`| ${route} | ${bytes} | ${bytes - baseline} | ${limit} | ${status} |`);
  console.log(`${status} ${route} — initial JS ${bytes} gzip bytes; baseline ${baseline}, limit ${limit}`);
  if (bytes > limit) exceeded = true;
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n');
}
if (exceeded) process.exitCode = 1;
