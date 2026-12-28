import {createHash} from 'node:crypto';

// A browser can coordinate idle tabs without seeing the HttpOnly cookie or
// the database's token hash. This label never grants access.
export function sessionScope(token:string) {
  return createHash('sha256').update('houseos:idle:v1:').update(token).digest('hex');
}
