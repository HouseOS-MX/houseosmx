export const PROVIDER_POLL_BASE_MS=10_000;
export const PROVIDER_POLL_MAX_MS=300_000;

export function isProviderFailureStatus(status:number){return status===502||status===503||status===504||status===522;}

export class ProviderPollBackoff{
  private failures=0;
  private allowedAt=0;
  constructor(private readonly random:()=>number=Math.random){}
  canRun(now=Date.now()){return now>=this.allowedAt;}
  failed(now=Date.now()){
    this.failures+=1;
    const exponential=Math.min(PROVIDER_POLL_MAX_MS,PROVIDER_POLL_BASE_MS*2**(this.failures-1));
    const jitter=Math.floor(exponential*0.2*this.random());
    const delay=Math.min(PROVIDER_POLL_MAX_MS,exponential+jitter);
    this.allowedAt=now+delay;
    return delay;
  }
  succeeded(){this.failures=0;this.allowedAt=0;}
  snapshot(){return{failures:this.failures,allowedAt:this.allowedAt};}
}

export class ProviderPollGate{
  private running=false;
  readonly backoff:ProviderPollBackoff;
  constructor(random:()=>number=Math.random){this.backoff=new ProviderPollBackoff(random);}
  tryStart(now=Date.now()){if(this.running||!this.backoff.canRun(now))return false;this.running=true;return true;}
  providerFailed(now=Date.now()){this.running=false;return this.backoff.failed(now);}
  succeeded(){this.running=false;this.backoff.succeeded();}
  finished(){this.running=false;}
}
