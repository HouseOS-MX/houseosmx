/** Serializes explicit actions only within the current mounted account.
 * A rejected action cancels dependent pending actions. Nothing persists offline.
 */
export class SessionCommandQueue {
 private tail:Promise<unknown>=Promise.resolve();
 private epoch=0;
 cancel(){this.epoch++;this.tail=Promise.resolve();}
 run<T>(command:()=>Promise<T>):Promise<T>{
  const epoch=this.epoch;
  const result=this.tail.then(async()=>{
   if(epoch!==this.epoch)throw new Error("Pending action cancelled. Review the current state and try again.");
   try{return await command();}catch(error){if(epoch===this.epoch)this.epoch++;throw error;}
  });
  this.tail=result.catch(()=>{});
  return result;
 }
}
