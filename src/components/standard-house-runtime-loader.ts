/** Module requests coalesce in the browser's module cache. No record cache,
 * provider initialization, request to an API, or authority is established here. */
type Workspace=typeof import('./StandardHouseRuntime')['default'];
let loaded:Workspace|null=null;
export const getStandardHouseRuntime=()=>loaded;
export const primeStandardHouseRuntime=(component:Workspace)=>{loaded=component};
export const loadStandardHouseRuntime=()=>loaded?Promise.resolve({default:loaded}):import('./StandardHouseRuntime').then(module=>{primeStandardHouseRuntime(module.default);return module});
