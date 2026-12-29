import {describe,expect,it} from 'vitest';
import {partnerPrintHtml} from '@/lib/event-partner-print';

const event = {title:'Año Nuevo',date:'2026-12-31',location:'Terraza · México'};
const task = {team:'Bar',at:'2026-12-31T23:40',task:'Preparar las uvas'};

describe('partner timeline printout',()=>{
 it('groups the selected tasks by their own year and local day without reordering or timezone shifts',()=>{
  const html=partnerPrintHtml({...event,rows:[
   task, {...task,team:'DJ',task:'Cuenta atrás'},
   {...task,at:'2027-01-01T00:05',task:'Tocar música'},
   {team:'Catering',task:'Confirmar menú'},
  ]});
  expect(html).toContain('Terraza · México');
  expect(html).toContain('Mexico City time');
  expect(html.match(/<h2>[^<]+<\/h2>/g)).toEqual([
   '<h2>Thursday, December 31, 2026</h2>','<h2>Friday, January 1, 2027</h2>','<h2>Time to confirm</h2>',
  ]);
  expect(html.match(/class="clock">[^<]+/g)).toEqual(['23:40','23:40','00:05','TBC'].map(time=>'class="clock">'+time));
  expect(html.indexOf('Preparar las uvas')).toBeLessThan(html.indexOf('Cuenta atrás'));
  expect(html.indexOf('Cuenta atrás')).toBeLessThan(html.indexOf('Tocar música'));
  expect(html.indexOf('Tocar música')).toBeLessThan(html.indexOf('Confirmar menú'));
 });
 it('escapes displayed text, omits private fields and needs no external resources',()=>{
  const input={...event,title:'Año & </title><script>1</script>',location:'<svg>',
   notes:'internal-only',rows:[{...task,team:'<b>DJ</b>',task:"Mix \"A\" & 'B' <img>",id:'internal-id',owner:'internal-name'}]};
  const html=partnerPrintHtml(input);
  expect(html).toContain('Año &amp; &lt;/title&gt;&lt;script&gt;1&lt;/script&gt;');
  expect(html).toContain('&lt;svg&gt;');
  expect(html).toContain('&lt;b&gt;DJ&lt;/b&gt;');
  expect(html).toContain('Mix &quot;A&quot; &amp; &#39;B&#39; &lt;img&gt;');
  expect(html).not.toMatch(/internal-|<script|<img|<svg|https?:|@import|url\(/i);
 });
 it('does not silently move invalid dates or invent missing times',()=>{
  const html=partnerPrintHtml({...event,date:'2026-02-29',rows:[
   {...task,at:'2026-02-29T11:00'}, {...task,at:'2026-12-31T24:61'}, {...task,at:'<script>'},
  ]});
  expect(html).toContain('Date to confirm');
  expect(html.match(/>TBC</g)).toHaveLength(3);
  expect(html).not.toMatch(/<script|March 1|24:61/);
  expect(partnerPrintHtml({...event,rows:[]})).toContain('No tasks selected.');
 });
});
