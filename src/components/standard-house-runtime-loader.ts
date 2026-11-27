/** Module requests coalesce in the browser's module cache. No record cache,
 * provider initialization, request to an API, or authority is established here. */
import {isStaffOverviewPath} from '@/domain/staff-overview';
let loaded:typeof import('./StandardHouseRuntime')|null=null;
export const getStandardHouseRuntime=()=>loaded?.default??null;
export const loadStandardHouseRuntime=()=>import('./StandardHouseRuntime').then(module=>{loaded=module;return module});

// Start a normal route's existing code download as soon as this entry evaluates,
// before React effects or authentication replies. Staff routes remain inert.
if(typeof window!=='undefined'&&!isStaffOverviewPath(window.location.pathname))void loadStandardHouseRuntime().catch(()=>{/* The visible workspace reports failure. */});
