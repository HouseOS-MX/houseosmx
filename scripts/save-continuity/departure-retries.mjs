import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Both callers isolate the property. Require the candidate marker and the exact
// synthetic reservation as a second check before submitting even a contact note.
export async function checkDepartureRetries(api, reservationID, header, candidate) {
  assert(/^TEST-GUEST-[a-f0-9]{16}$|^E2E-CONDUCT-R1$/.test(reservationID));
  const read = await api.get('/api/integrations/cloudbeds/today',{maxRedirects:0});
  assert.equal(read.status(),200);
  assert.equal(read.headers()[header],candidate);
  const today = await read.json();
  assert(today.inHouse.some(row=>row.reservationID===reservationID && row.status==='checked_in'));
  const send = async command => {
    const response = await api.post('/api/front-desk/late-checkout',{
      data:{date:today.date,reservationID,...command},maxRedirects:0,
    });
    assert.equal(response.headers()[header],candidate);
    return {status:response.status(),body:await response.json()};
  };
  const readControl = async () => {
    const response = await api.get('/api/shared/frontdesk-late-checkout-'+today.date,{maxRedirects:0});
    assert.equal(response.status(),200);
    return response.json();
  };
  const before = await readControl();
  const contact = {action:'CONTACT',note:'Synthetic contact '+randomUUID(),requestId:randomUUID()};
  const pair = await Promise.all([send(contact),send(contact)]);
  assert(pair.every(r=>r.status===200),JSON.stringify(pair.map(r=>[r.status,r.body.error])));
  assert.equal(pair.filter(r=>r.body.alreadySaved).length,1);
  const first = await readControl();
  assert.equal(first.revision,(before.revision||0)+1);
  assert.equal(first.state[reservationID].contactNote,contact.note);
  assert.equal((await send({...contact,note:'Different input using the same reference'})).status,409);
  assert.equal((await readControl()).revision,first.revision);
  // Two genuinely separate attempts may carry the same note.
  assert.equal((await send({...contact,requestId:randomUUID()})).status,200);
  assert.equal((await readControl()).revision,first.revision+1);
  const legacy = {action:'CONTACT',note:'Synthetic old-tab note '+randomUUID()};
  assert.equal((await send(legacy)).status,200);
  const repeated = await send(legacy);
  assert.equal(repeated.status,409);
  assert.equal(repeated.body.alreadySaved,true);
  assert.equal((await readControl()).revision,first.revision+2);
  const obsolete = await send(contact);
  assert.equal(obsolete.status,409);
  assert.equal(obsolete.body.alreadySaved,true);
  // The actual policy requires a time later on the same Mexico City clock day.
  // At 23:59 that action has no valid input; cover contact and reversion regardless.
  const clock = new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const canApprove = clock !== '23:59';
  if(canApprove){
    const approve = {action:'APPROVE',checkoutTime:'23:59',note:'Synthetic approval',requestId:randomUUID()};
    const original = await send(approve);
    assert.equal(original.status,200);
    const duplicate = await send(approve);
    assert.equal(duplicate.body.alreadySaved,true);
    assert.equal(duplicate.body.approvalId,original.body.approvalId);
  }
  const revert = {action:'REVERT',requestId:randomUUID()};
  assert.equal((await send(revert)).status,200);
  assert.equal((await send(revert)).body.alreadySaved,true);
  const last = await readControl();
  assert.equal(last.revision,first.revision+3+Number(canApprove));
  assert.equal(last.state[reservationID].contactNote,legacy.note);
}
