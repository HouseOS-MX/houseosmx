import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {CurrentWeatherIcon} from '@/components/CurrentWeatherIcon';
import {currentWeatherPresentation} from '@/domain/current-weather-presentation';
import {TodayContextPanel,type TodayForecast} from '@/components/HouseTodayPanels';

const date='2026-11-18';
const currentWeatherIconKind=(code:unknown,isDay?:number)=>currentWeatherPresentation(code,isDay).kind;
const weather:TodayForecast={current:{temperature_2m:14,weather_code:2},daily:{precipitation_probability_max:[49],temperature_2m_max:[23],temperature_2m_min:[12]},hourly:{time:[date+'T10:00',date+'T11:00'],precipitation_probability:[0,0],precipitation:[0,0]}};
const props={operatingDate:date,pms:{asOf:date+'T15:00:00Z'},pmsFailed:false,weather,weatherFailed:false,guestIntel:null,guestIntelFailed:true,workQueue:null,workQueueAttempted:true,workState:{},blockedUnitIDs:new Set<string>(),birthdayAllowed:false};
const cell=(html:string)=>{const start=html.indexOf('<span>Weather</span>');return html.slice(start,html.indexOf('</div>',start));};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(date+'T15:00:00Z');vi.stubGlobal('fetch',vi.fn(()=>{throw Error('An icon must never request weather')}));});
afterEach(()=>{expect(fetch).not.toHaveBeenCalled();vi.useRealTimers();vi.unstubAllGlobals();});

describe('existing current weather code presentation',()=>{
 it.each([[0,'clear'],[1,'partly-cloudy'],[2,'partly-cloudy'],[3,'overcast'],[45,'fog'],[48,'fog'],[51,'drizzle'],[53,'drizzle'],[55,'drizzle'],[56,'drizzle'],[57,'drizzle'],[61,'rain'],[63,'rain'],[65,'rain'],[66,'rain'],[67,'rain'],[71,'snow'],[73,'snow'],[75,'snow'],[77,'snow'],[80,'rain'],[81,'rain'],[82,'rain'],[85,'snow'],[86,'snow'],[95,'thunder'],[96,'thunder'],[97,'thunder'],[99,'thunder']])('maps current WMO %s to %s', (code,kind)=>{
  expect(currentWeatherIconKind(code)).toBe(kind);
  expect(renderToStaticMarkup(<CurrentWeatherIcon code={code}/>)).toContain(`data-current-weather-icon="${kind}"`);
 });
 it.each([undefined,null,NaN,Infinity,-1,2.5,4,123,'0'])('unknown current code %s never becomes clear weather',code=>expect(currentWeatherIconKind(code)).toBe('unknown'));
 it('uses a moon only with explicit provider night evidence, never the browser clock',()=>{
  expect(currentWeatherIconKind(0,0)).toBe('clear-night');expect(currentWeatherIconKind(2,0)).toBe('partly-cloudy-night');
  for(const phase of [undefined,1,2,NaN])expect(currentWeatherIconKind(0,phase)).toBe('clear');
  vi.setSystemTime(date+'T06:30:00Z');expect(currentWeatherIconKind(0)).toBe('clear');
  expect(currentWeatherIconKind(undefined,0)).toBe('unknown');
 });
 it('keeps the SVG decorative, monochrome, nonfocusable and without duplicate weather speech',()=>{
  const html=renderToStaticMarkup(<CurrentWeatherIcon code={2}/>);
  expect(html).toContain('aria-hidden="true"');expect(html).toContain('focusable="false"');expect(html).toContain('stroke="currentColor"');
  expect(html).not.toMatch(/<title|aria-label|role="alert"|<animate|onload|<image/);
 });
 it.each([[3,'overcast','Overcast'],[85,'snow','Snow showers'],[86,'snow','Heavy snow showers']])('keeps the corrected current text and glyph consistent for code %s',(code,kind,label)=>{
  expect(currentWeatherPresentation(code)).toEqual({kind,label});
  const html=cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={{...weather,current:{temperature_2m:14,weather_code:Number(code)}}}/>));expect(html).toContain(`14°C · ${label}`);expect(html).toContain(`data-current-weather-icon="${kind}"`);
 });
});

describe('shared House/Staff/Front Desk Weather card',()=>{
 it('matches the existing screenshot condition and preserves every temperature, label and forecast detail',()=>{
  const before=JSON.stringify(weather),html=cell(renderToStaticMarkup(<TodayContextPanel {...props}/>));
  expect(html).toContain('data-current-weather-icon="partly-cloudy"');expect(html).toContain('14°C · Partly cloudy');
  expect(html).toContain('No rain window expected from now · max 49% · High 23° / Low 12°');expect(JSON.stringify(weather)).toBe(before);
 });
 it('does not substitute forecast rain or daily high/low for the current clear condition',()=>{
  const forecast:TodayForecast={...weather,current:{temperature_2m:14,weather_code:0},daily:{precipitation_probability_max:[100],temperature_2m_max:[28],temperature_2m_min:[5]},hourly:{time:[date+'T10:00'],precipitation_probability:[90],precipitation:[2]}};
  const html=cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={forecast}/>));
  expect(html).toContain('data-current-weather-icon="clear"');expect(html).toContain('14°C · Clear');expect(html).toContain('Rain expected 10:00–11:00');expect(html).toContain('High 28° / Low 5°');
 });
 it('never reuses a retained sunny icon when the existing caller reports a failed or non-current read',()=>{
  const html=cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={{...weather,current:{temperature_2m:14,weather_code:0}}} weatherFailed/>));
  expect(html).toContain('Weather unavailable');expect(html).toContain('data-current-weather-icon="unknown"');expect(html).not.toContain('data-current-weather-icon="clear"');
 });
 it('keeps loading and missing-current evidence unknown without new requests',()=>{
  const loading=cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={null}/>));expect(loading).toContain('Loading weather');expect(loading).toContain('data-current-weather-icon="unknown"');
  const missing=cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={{daily:weather.daily}}/>));expect(missing).toContain('data-current-weather-icon="unknown"');expect(missing).toContain('Weather unavailable');expect(missing).not.toContain('0°C');
 });
 it.each([NaN,Infinity])('does not present a known condition as current with invalid temperature %s',temperature=>{
  const html=cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={{...weather,current:{temperature_2m:temperature,weather_code:0}}}/>));expect(html).toContain('Weather unavailable');expect(html).toContain('data-current-weather-icon="unknown"');expect(html).not.toContain('data-current-weather-icon="clear"');
 });
 it('does not expose a condition icon or weather details when Weather is restricted',()=>{
  const html=cell(renderToStaticMarkup(<TodayContextPanel {...props} weatherAllowed={false}/>));expect(html).toContain('Restricted');expect(html).not.toContain('<svg');expect(html).not.toContain('14°C');expect(html).not.toContain('High 23°');
 });
 it('shares the same qualified current icon with the existing Front Desk-specific composition',()=>{
  const house=cell(renderToStaticMarkup(<TodayContextPanel {...props} canonicalEvidence/>)),front=cell(renderToStaticMarkup(<TodayContextPanel {...props} frontDeskFlows={{arrivals:2,pendingArrivalUnits:1,departures:3,pendingDepartureUnits:1}}/>));
  expect(front).toBe(house);expect(front).toContain('partly-cloudy');
 });
 it('reproduces the condition after snapshot serialization and honors available day/night without altering the source clock',()=>{
  const snapshot={...weather,current:{...weather.current!,is_day:0,time:date+'T09:00'}};
  const copied=JSON.parse(JSON.stringify(snapshot));
  const before=JSON.stringify(copied);expect(cell(renderToStaticMarkup(<TodayContextPanel {...props} weather={copied}/>))).toContain('partly-cloudy-night');expect(JSON.stringify(copied)).toBe(before);
 });
});
