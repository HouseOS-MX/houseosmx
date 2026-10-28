import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const tokens=Object.fromEntries([...readFileSync('src/app/design-tokens.css','utf8').matchAll(/(--[\w-]+):\s*(#[\da-f]{6})/gi)].map(m=>[m[1],m[2]]));
const luminance=(hex:string)=>hex.slice(1).match(/../g)!.map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a:string,b:string)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};

describe('Overview scoped color roles and contrast',()=>{
 it('uses existing navy and warm-white tokens only on the independent Signal section',()=>{
  const css=readFileSync('src/components/HouseGuestExperiencePulse.module.css','utf8');
  const rule=css.match(/\.signalSection\{([^}]+)\}/)![1];
  expect(rule).toContain('background:var(--blue)');expect(rule).toContain('color:var(--white)');
  expect(rule).toContain('--muted:var(--color-on-dark-muted)');expect(rule).toContain('--line:var(--color-info-border)');
  expect(css).toContain('.signalHeading .value{min-height:0;font-size:18px;line-height:1.2;color:inherit}');
  expect(css).toContain('.signalHeading:focus-visible,.signalItem:focus-visible{outline:2px solid var(--orange)');
  expect(rule).not.toMatch(/gradient|animation|filter/);expect(rule).toContain('box-shadow:none');
 });
 it.each(['--color-inverse-text','--color-on-dark-muted'])('%s is readable on navy',token=>{
  expect(contrast(tokens[token],tokens['--color-info'])).toBeGreaterThanOrEqual(4.5);
 });
 it.each(['--color-accent','--color-info-border'])('%s remains distinguishable on navy',token=>{
  expect(contrast(tokens[token],tokens['--color-info'])).toBeGreaterThanOrEqual(3);
 });
 it.each(['--color-success','--color-warning','--color-danger','--color-text-muted'])('%s remains distinguishable on neutral KPI cards',token=>{
  expect(contrast(tokens[token],tokens['--color-surface'])).toBeGreaterThanOrEqual(3);
 });
});
