import {describe,expect,it,vi} from 'vitest';
import {reviewSignals,feedbackReview,subjectDay} from '@/app/operations/signals/review';
import type {HouseSignal} from '@/server/three-s-read';
import type {ManualSignal} from '@/server/manual-signals';

const today='2026-12-14';
function auto(id:string,metrics:Record<string,unknown>,overrides:Partial<HouseSignal>={}):HouseSignal{
 return {id,signal_key:id,metrics_json:metrics,status:'ACTIVE',polarity:'NEUTRAL',severity:'INFO',
  detected_at:'2026-08-03T08:00:00Z',...overrides} as HouseSignal;
}
describe('Signals presentation only',()=>{
 it('separates past subject dates from detection dates and preserves warnings and each record once',()=>{
  const past={subjectDate:'2026-12-13'};
  const rows=[
   auto('watch',{}, {status:'WATCHING'}),auto('unknown',{serviceDate:'2026-02-31'}),
   auto('birthday',{birthdayDate:today}),auto('future',{subjectDate:'2026-12-16'},{polarity:'STRENGTH'}),
   auto('event-readiness:1',{startAt:'2026-12-14T01:00:00Z'}),auto('bar',{serviceDate:'2026-12-13'}),
   auto('attention',past,{severity:'ATTENTION'}),auto('urgent',past,{severity:'CRITICAL'}),
   auto('past-win',past,{polarity:'STRENGTH'}),auto('coverage',{}, {severity:'WATCH'}),
  ];
  const before=JSON.stringify(rows);
  const review=reviewSignals(rows,today);
  expect(review.warnings.map(x=>x.id)).toEqual(['urgent','attention']);
  expect(review.history.map(x=>x.id)).toEqual(['event-readiness:1','bar','past-win']);
  expect(review.information.map(x=>x.id)).toEqual(['unknown','birthday']);
  expect(review.positive.map(x=>x.id)).toEqual(['future']);
  expect(review.watch).toHaveLength(2);
  expect(new Set(Object.values(review).flat())).toEqual(new Set(rows));
  expect(JSON.stringify(rows)).toBe(before);
  expect(subjectDay(auto('event-readiness:2',{startAt:'2026-12-14T06:00:00Z'}))).toBe(today);
 });
 it('keeps restricted guest reports out of the automatic summary',()=>{
  const rows=[auto('manual-review:restricted:0',{}),auto('other',{manual:{}})];
  expect(Object.values(reviewSignals(rows,today)).flat()).toEqual([]);
 });
 it('groups matching open titles by distinct sources and domain, leaving resolved and dismissed evidence accessible',()=>{
  const issue=(id:string,sourceId:string,status='WATCHING',domain='GUEST')=>({
   id,title:'Slow arrival',domain,status,metrics_json:{manual:{sourceId}}
  } as ManualSignal);
  const rows=[issue('a','1'),issue('b','1'),issue('c','2','RESOLVED'),issue('d','3','DISMISSED'),issue('e','4','ACTIVE','EVENTS')];
  expect(feedbackReview(rows).repeats).toEqual([]);
  const result=feedbackReview([...rows,issue('f','5','ACTIVE')]);
  expect(result.repeats.map(x=>x.sources)).toEqual([2]);
  expect(result.history.map(x=>x.id)).toEqual(['c','d']);
  expect(result.open).toHaveLength(4);
 });
});

import {renderToStaticMarkup} from 'react-dom/server';
import SignalsPage from '@/app/operations/signals/page';
const read=vi.hoisted(()=>vi.fn());
vi.mock('@/server/three-s-read',()=>({getThreeSAlerts:read}));
vi.mock('@/app/operations/signals/ManualSignals',()=>({default:()=>null}));
it('renders occupancy evidence, links, archived bookmarks and incomplete coverage without inventing work',async()=>{
 const warning=auto('occupancy-threshold:1',{subjectDate:'2099-12-24',sourceState:'CURRENT',signalState:'BELOW_THRESHOLD',occupancyPct:59,thresholdPct:75},{severity:'ATTENTION',signal_type:'ANOMALY',domain:'REVENUE'});
 const old=auto('old',{serviceDate:'2020-12-22'},{signal_type:'PATTERN',domain:'BAR'});
 read.mockResolvedValueOnce({signals:[old,warning],standards:[],signalRequirements:[{id:'one',signal_id:warning.id,status:'OPEN',required_outcome:'Plan inventory'}]});
 const html=renderToStaticMarkup(await SignalsPage({}));
 expect(html).toContain('59% against a 75% target');
 expect(html).toContain('/operations/requirements/one');
 expect(html).toContain('id="signal-old"');
 expect(html.indexOf('History · past dates')).toBeLessThan(html.indexOf('id="signal-old"'));
 read.mockRejectedValueOnce(Error('No source'));
 const offline=renderToStaticMarkup(await SignalsPage({}));
 expect(offline).toContain('Automatic signals unavailable');
 expect(offline).not.toContain('No automatic warnings');
});
