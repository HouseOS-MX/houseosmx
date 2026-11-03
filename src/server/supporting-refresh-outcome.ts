import {AsyncLocalStorage} from 'node:async_hooks';

// Execution evidence is separate from coverage. A source may return retained
// values after catching a request error; that must not become a coverage warning.
const execution=new AsyncLocalStorage<{failed:boolean}>();
export function supportingRefreshFailed(){const current=execution.getStore();if(current)current.failed=true;}
export async function captureSupportingRefresh<T>(run:()=>Promise<T>){
 const current={failed:false};
 return execution.run(current,async()=>({value:await run(),succeeded:!current.failed}));
}
