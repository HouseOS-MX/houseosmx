import {expect,it} from 'vitest';
import {WorkloadConnection,constrainedConnections,enforceBudget,type Measurement} from '../helpers/performance-workload';
const sample:Measurement={phase:'SAVE',modelMs:1,requests:2,reads:1,writes:1,requestBytes:500,responseBytes:200,pending:0};
it.each(['requestBytes','responseBytes','requests','reads','writes','pending'] as const)('rejects a reproducible %s regression rather than waiving timing noise',key=>{
 const budget={[key]:sample[key]};expect(()=>enforceBudget(sample,budget)).not.toThrow();
 expect(()=>enforceBudget({...sample,[key]:sample[key]+1},budget)).toThrow('exceeds');
 expect(()=>enforceBudget({...sample,[key]:NaN},budget)).toThrow('Invalid');
});
it('records body transfer and independent pending work without opening an external connection',async()=>{
 const connection=new WorkloadConnection(constrainedConnections[0],()=>({response:Response.json({ok:true})}));
 const result=connection.fetch('/fixture');await connection.drive(()=>expect(connection.rows[0]?.completed).toBe(true),async()=>{});
 expect(await (await result).json()).toEqual({ok:true});expect(connection.rows[0].responseBytes).toBe(Buffer.byteLength('{"ok":true}'));
 await expect(connection.fetch('https://not-allowed.invalid/private')).rejects.toThrow('external request');
});
