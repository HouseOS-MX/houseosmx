import {expect,it} from 'vitest';
import {allPermissions,permissionGroups,rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {paymentAuthority} from '@/domain/payment-authority';

it('exposes existing Money Control and separate budget management in supported administration',()=>{
 expect(permissionGroups['Money + payments']).toContain('MONEY_CONTROL');
 expect(allPermissions).toContain('MONEY_CONTROL');
 expect(allPermissions).toContain('PAYMENT_BUDGET_MANAGE');
});
it('keeps delegated budget management out of non-Owner role defaults and implicit ALL',()=>{
 for(const [role,permissions] of Object.entries(rolePermissions))if(role!=='Owner')expect(permissions).not.toContain('PAYMENT_BUDGET_MANAGE');
 const profile:AccessProfile={id:'synthetic',label:'Synthetic',mode:'USER',permissions:'ALL',properties:['8335835769864192']};
 expect(paymentAuthority(profile)).toMatchObject({manageBudget:false,ownerException:false});
 expect(paymentAuthority({...profile,permissions:['MONEY_CONTROL']})).toMatchObject({manageBudget:false,ownerException:false});
});
