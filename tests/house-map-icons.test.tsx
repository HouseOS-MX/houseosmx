import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {HouseMapLegend,HouseMapStatusIcon} from '@/components/HouseMapStatus';

describe('accessible map state symbols',()=>{
  it('distinguishes occupied from verified ready and vacant from unknown without color',()=>{
    const markup=(status:string)=>renderToStaticMarkup(<HouseMapStatusIcon status={status}/>);
    expect(markup('OCCUPIED')).toContain('aria-label="Occupied"');
    expect(markup('READY')).toContain('aria-label="Verified ready"');
    expect(markup('VACANT')).toContain('aria-label="Vacant"');
    expect(markup('UNKNOWN')).toContain('aria-label="Unknown"');
    expect(renderToStaticMarkup(<HouseMapStatusIcon status="READY" area/>)).toContain('aria-label="Ready"');
    expect(markup('OCCUPIED')).not.toBe(markup('READY'));
    expect(markup('VACANT')).not.toBe(markup('UNKNOWN'));
    for(const state of ['TURNOVER_DUE','CLEANING','INSPECTION_DUE','AT_RISK','BLOCKED']){
      expect(markup(state)).toContain(`data-room-primary-state="${state}"`);
      expect(markup(state)).toContain('role="img"');
      expect(markup(state)).toContain('aria-hidden="true"');
    }
  });
  it('uses the same symbols in the compact legend and never adds actions',()=>{
    const html=renderToStaticMarkup(<HouseMapLegend/>);
    expect(html.match(/data-room-primary-state=/g)).toHaveLength(8);
    expect(html).not.toContain('role="img"');
    expect(html).toContain('Awaiting inspection');
    expect(html).toContain('Vacant / unknown');
    expect(html).not.toMatch(/<button|<a |<input/);
  });
});
