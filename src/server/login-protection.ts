import {createHash,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';
import {ProviderUnavailableError} from './provider-errors';

export const LOGIN_POLICY={accountAttempts:5,accountWindowMs:15*60_000,lockMs:15*60_000,trafficAttempts:100,trafficWindowMs:60_000} as const;
export const LOGIN_FAILURE='User code or PIN is incorrect, or sign-in is temporarily limited. Wait and try again.';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export const UNKNOWN_LOGIN_SOURCE=hash('houseos:unknown-source');
export const loginAccount=(code:string)=>/^\d{2}$/.test(code)&&code!=='00'?code:'invalid';

/** Only the platform-controlled header supplies traffic identity; generic forwarded headers are untrusted. */
export function loginSource(headers:Headers):string{
 const ip=process.env.VERCEL?headers.get('x-vercel-forwarded-for')?.trim():undefined;
 if(!ip||!isIP(ip))return UNKNOWN_LOGIN_SOURCE;
 if(isIP(ip)===4)return hash('ip:'+ip);
 const canonical=new URL('http://['+ip+']/').hostname.slice(1,-1);
 const halves=canonical.split('::'),left=halves[0].split(':').filter(Boolean),right=(halves[1]||'').split(':').filter(Boolean);
 const words=halves.length===2?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
 const numbers=words.map(word=>parseInt(word,16));
 if(numbers.slice(0,5).every(x=>x===0)&&numbers[5]===65535)return hash('ip:'+[(numbers[6]>>8),numbers[6]&255,numbers[7]>>8,numbers[7]&255].join('.'));
 return hash('ipv6/64:'+numbers.slice(0,4).map(x=>x.toString(16)).join(':'));
}

// Unknown and inactive accounts incur the same PIN derivation as an active account.
export function loginPinMatches(pin:string,row?:{pin_salt:string;pin_hash:string}):boolean{
 const expected=Buffer.from(row?.pin_hash||'0'.repeat(64),'hex');
 const actual=scryptSync(/^\d{4}$/.test(pin)?pin:'invalid',row?.pin_salt||'houseos-unknown-login',32);
 return Boolean(row&&/^\d{4}$/.test(pin)&&expected.length===actual.length&&timingSafeEqual(expected,actual));
}
export function loginSecurityEvent(outcome:'invalid'|'limited'|'verified'|'unavailable',account:string,source:string,requestId:string){
 console.info(JSON.stringify({event:'login_security',outcome,account,source,requestId}));
}
export function loginStorageUnavailable(requestId=randomUUID(),cause?:unknown){
 return new ProviderUnavailableError({code:'AUTH_PROVIDER_UNAVAILABLE',message:'Login protection storage is unavailable; access was not granted.',requestId,durationMs:0,cause});
}
