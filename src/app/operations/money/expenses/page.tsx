'use client';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {AccountingExpenses} from '@/components/AccountingExpenses';
export default function ExpensesPage(){
 const {user,profile,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED'||!user||!profile||!hasPropertyAccess(profile,'8335835769864192')||!hasPermission(profile,'MONEY_CONTROL'))return <div className="page"><h1>Expenses</h1><p>Money Control and matching property access are required.</p></div>;
 return <AccountingExpenses key={clientSecurityIdentity(user,profile)} actorId={user.id} />;
}
