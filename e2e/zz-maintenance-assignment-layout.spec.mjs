import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../src/app/intake-tools.css',import.meta.url),'utf8');
test('maintenance assignment action stays reachable in narrow ticket columns',async({page})=>{
  for(const width of [1440,1024,768,390]){
    await page.setViewportSize({width,height:900});
    for(const columnWidth of [width-48,Math.min(460,width-48)]){
      await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;padding:24px}${css}</style><div style="width:${columnWidth}px"><div class="maintenance-row"><div>URGENT</div><div><b>Synthetic ticket</b><div class="maintenance-evidence maintenance-assignment"><select aria-label="Person"><option>Choose person</option></select><input placeholder="Required outcome"><input placeholder="Due commitment"><button>Update assignment</button></div></div><div class="maintenance-actions">DIAGNOSING</div></div></div>`);
      const bounds=await page.locator('.maintenance-assignment').evaluate(el=>{const box=el.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,contained:[...el.children].every(child=>{const r=child.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1})}});
      expect(bounds.overflow,`${width}/${columnWidth} page overflow`).toBe(false);
      expect(bounds.contained,`${width}/${columnWidth} controls reachable`).toBe(true);
      await page.getByRole('button',{name:'Update assignment'}).click();
    }
  }
});
