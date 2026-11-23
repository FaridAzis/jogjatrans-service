// Read-only production probe. Uses a random, unowned booking ID and a fake phone number.
// Does not create, modify, or inspect any real booking.
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
const base=(process.env.BASE_URL||'https://jogjatrans-service.jogjawisata.workers.dev').replace(/\/$/,'');
const bookingId='RT-'+randomBytes(5).toString('hex').toUpperCase();
const res=await fetch(base+'/api/v1/rentals/lookup',{
  method:'POST',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({bookingId,customerPhone:'08000000000'})
});
assert.equal(res.status,404,'Unknown booking and fake phone must not authenticate');
const data=await res.json();
assert.equal(data.code,'NOT_FOUND');
assert.equal(data.accessToken,undefined);
assert.equal(data.customerPhone,undefined);
console.log('LULUS: phone lookup is reachable in production and rejects an unmatched request without disclosing data.');
