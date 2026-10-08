import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

// No new credential column: the existing salted PIN hash changes on every reset.
// A session issued during a managed DELETE/PIN-write gap is invalid after reset.
const verifiedCredentials=new WeakMap<object,string>();
export class SessionIssuanceError extends Error{}
export function recordVerifiedCredential<T extends object>(user:T,credentialHash:string):T{verifiedCredentials.set(user,credentialHash);return user;}
export function matchesVerifiedCredential(user:object,credentialHash:string){return verifiedCredentials.get(user)===credentialHash;}
const seal=(nonce:string,userId:string,credentialHash:string)=>createHmac('sha256',credentialHash).update(`${userId}:${nonce}`).digest('hex');
export function createSessionToken(userId:string,credentialHash:string){const nonce=randomBytes(32).toString('base64url');return `s1.${nonce}.${seal(nonce,userId,credentialHash)}`;}
export function sessionTokenMatchesCredential(token:string,userId:string,credentialHash:string){
 // Existing opaque cookies retain their stored-hash validation until revoked.
 if(!token.startsWith('s1.'))return true;
 const parts=token.split('.');if(parts.length!==3||!/^[A-Za-z0-9_-]{43}$/.test(parts[1])||!/^[a-f0-9]{64}$/.test(parts[2]))return false;
 const expected=Buffer.from(seal(parts[1],userId,credentialHash),'hex'),actual=Buffer.from(parts[2],'hex');return timingSafeEqual(actual,expected);
}
