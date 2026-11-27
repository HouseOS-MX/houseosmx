/** Module requests coalesce in the browser's module cache. No record cache,
 * provider initialization, request to an API, or authority is established here. */
let loaded:typeof import('./StandardHouseRuntime')|null=null;
export const getStandardHouseRuntime=()=>loaded?.default??null;
export const loadStandardHouseRuntime=()=>import('./StandardHouseRuntime').then(module=>{loaded=module;return module});
