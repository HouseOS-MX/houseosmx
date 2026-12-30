import {createHash,randomBytes} from 'node:crypto';
import {getSharedDocumentRaw,saveSharedDocument} from './house-store';
import {readWorldBar,worldBarProperty} from './world-at-bar';
import {readWorldBarHistory} from './world-bar-history';
import {WorldBarError} from '@/domain/world-at-bar';

const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const scope=()=>'bar-display-v1:'+worldBarProperty();
type Pairing={challenge?:string;until?:number;token?:string;expires?:number};
export const sessionSeconds=30*86400;
export const cookieName='houseos_bar_screen';
async function pairing(){
 const doc=await getSharedDocumentRaw(scope());
 return {state:(doc?.state||{}) as Pairing,revision:doc?.revision??0};
}
async function commit(state:Pairing,revision:number,by:string){
 const result=await saveSharedDocument(scope(),state,revision,by);
 if(!result.ok)throw new WorldBarError('TV pairing changed. Check the TV and try again.',409);
}
export async function manageDisplay(action:string,user:string){
 const {state,revision}=await pairing();
 const connected=!!state.token&&Number(state.expires)>Date.now();
 if(action==='status')return {connected};
 if(action==='disconnect'){await commit({},revision,user);return {connected:false};}
 if(action!=='issue')throw new WorldBarError('Unknown display action.');
 const code=Array.from(randomBytes(10),v=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[v%32]).join('');
 await commit({...state,challenge:digest(code),until:Date.now()+300000},revision,user);
 return {connected,code};
}
export async function exchangeDisplay(code:string){
 const invalid=()=>new WorldBarError('That TV code is invalid or expired.',403);
 if(!/^[A-Z2-9]{10}$/.test(code))throw invalid();
 const {state,revision}=await pairing();
 if(!(Number(state.until)>Date.now())||state.challenge!==digest(code))throw invalid();
 const token=randomBytes(32).toString('hex');
 await commit({token:digest(token),expires:Date.now()+sessionSeconds*1000},revision,'Bar display linked');
 return token;
}
export async function displayAllowed(token:string){
 if(!/^[0-9a-f]{64}$/.test(token))return false;
 const {state}=await pairing();
 return Number(state.expires)>Date.now()&&state.token===digest(token);
}
// Never send a staff snapshot, actor, receipt, game ID, user info or order data.
export async function scoreboard(){
 const {game,revision,closing,asOf,summary}=await readWorldBar(worldBarProperty(),{id:'',name:''});
 return {counts:game?.counts??{},revision,deadline:closing.deadline,asOf,pace:summary.pace,date:summary.date,todayLeaders:summary.todayLeaders};
}
export async function pastWinners(){
 const data=await readWorldBarHistory(worldBarProperty());
 return data.previousNights.map(n=>({date:n.date,count:n.count,status:n.status,countries:n.winners.map(w=>w.country)}));
}
