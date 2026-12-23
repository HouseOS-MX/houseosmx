import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {Status} from '@/components/Primitives';

const css=readFileSync('src/app/design-tokens.css','utf8');
const tokens=Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})/gi)].map(m=>[m[1],m[2]]));
for(const [,name,target] of css.matchAll(/(--[\w-]+):\s*var\((--color-(?:success|danger))\)/g))tokens[name]=tokens[target];
const luminance=(hex:string)=>hex.slice(1).match(/../g)!.map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};

describe('operational palette accessibility and independent assessment surfaces',()=>{
 it.each(['ready','success','work','info','warning','danger','special','occupied'])('%s has readable normal-sized text on its operational surface',role=>{
  expect(contrast(tokens[`--color-${role}-ink`],tokens[`--color-${role}-surface`])).toBeGreaterThanOrEqual(4.5);
 });
 it.each(['--color-on-dark-muted','--color-on-dark-secondary','--color-on-dark-success','--color-on-dark-warning','--color-on-dark-danger'])('%s is readable on charcoal command surfaces',token=>{
  expect(contrast(tokens[token],tokens['--color-inverse-raised'])).toBeGreaterThanOrEqual(4.5);
 });
 it('shares Guest Signals red across negative states and management announcements',()=>{
  expect(tokens['--color-danger']).toBe('#8b4639');
  for(const name of ['--red','--color-danger-ink','--color-danger-border'])expect(tokens[name]).toBe(tokens['--color-danger']);
  expect(readFileSync('src/components/GuestSignalsUrgency.module.css','utf8')).toContain('--urgency-action:var(--red)');
  expect(readFileSync('src/components/FrontDeskAnnouncement.module.css','utf8')).toContain('.owner {color:var(--red)}');
 });
 it('shares one green across success, readiness and map indicators',()=>{
  const green=tokens['--color-success'];
  for(const role of ['ready','success'])for(const part of ['ink','border'])expect(tokens[`--color-${role}-${part}`]).toBe(green);
  expect(contrast(green,tokens['--color-inverse-raised'])).toBeGreaterThanOrEqual(3);
  expect(contrast(green,'#ffffff')).toBeGreaterThanOrEqual(4.5);
  const map=readFileSync('src/components/HouseInventoryMap.module.css','utf8');
  expect(map).toContain('.OCCUPIED,.INCOMING {color:var(--green)}');
  expect(map).toContain('.INCOMING svg {border-bottom:2px dashed currentColor}');
 });
 it('retains the structural and identity foundation and readable light-surface secondary text',()=>{
  expect(tokens).toMatchObject({'--color-inverse-raised':'#262622','--color-canvas':'#eceae3','--color-surface':'#f7f5ef','--color-text':'#171715','--color-accent':'#ff5a2c','--color-success':'#39815e','--color-info':'#283e57'});
  for(const surface of ['--color-canvas','--color-surface'])expect(contrast(tokens['--color-text-muted'],tokens[surface])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(tokens['--color-text'],tokens['--color-accent'])).toBeGreaterThanOrEqual(4.5);
 });
 it('keeps Overview KPI surfaces neutral and performance indicators separate from operational state surfaces',()=>{
  const kpi=readFileSync('src/components/OverviewKpiStatus.module.css','utf8');
  expect(kpi).toContain('background:var(--paper2)');
  for(const hex of ['#c6d0c2','#d9cda9','#cfb0a5']){expect(kpi).not.toContain(hex);expect(Object.values(tokens)).not.toContain(hex)}
  for(const token of ['green','amber','red'])expect(kpi).toContain(`--kpi-accent:var(--${token})`);
 });
 it.each(['READY','VERIFIED','INSPECTION_DUE','SUBMITTED','CLEANING','AT_RISK','BLOCKED','UNKNOWN'])('keeps the %s textual state when color is unavailable',state=>{
  const html=renderToStaticMarkup(<Status state={state}/>);
  expect(html).toContain(`data-state="${state}"`);expect(html).toContain(state.replaceAll('_',' '));
 });
 it('gives keyboard focus a contrasting technical outline on paper and orange outline on charcoal',()=>{
  const globals=readFileSync('src/app/globals.css','utf8');
  expect(globals).toContain(':where(a,button,input,select,textarea,[tabindex]):focus-visible{outline:2px solid var(--color-info)');
  expect(globals).toContain('.card.dark :focus-visible,.sidebar :focus-visible{outline-color:var(--orange)}');
  expect(contrast(tokens['--color-info'],tokens['--color-surface'])).toBeGreaterThanOrEqual(3);
  expect(contrast(tokens['--color-accent'],tokens['--color-inverse-raised'])).toBeGreaterThanOrEqual(3);
 });
});
