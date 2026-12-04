import assert from 'node:assert/strict';
import test from 'node:test';
import {observeWorkerRecoveryGate} from './pm030-postrotation-baseline.mjs';

const selector='HOTEL_ORIGIN_STAGING_E6_BOOKING_ID';
const flag='HOTEL_ORIGIN_STAGING_E6_ENABLED';

test('closed audit recognizes an unchanged fixture selector with the fault disabled',()=>{
 const baseline={[selector]:'fixture-a',[flag]:'false'};
 assert.deepEqual(observeWorkerRecoveryGate(baseline,{...baseline}),{
  fixtureBindingPresent:true,fixtureBindingsMatchBaseline:true,baselineFaultFlagsOff:true,activeFaultFlagsOff:true,
 });
 assert.equal(observeWorkerRecoveryGate({},{}).fixtureBindingPresent,false);
});

test('closed audit rejects selector drift or any non-closed fault flag',()=>{
 const baseline={[selector]:'fixture-a',[flag]:'false'};
 for(const current of [{[selector]:'fixture-b'},{[selector]:''},{}]){
  assert.equal(observeWorkerRecoveryGate(baseline,current).fixtureBindingsMatchBaseline,false);
 }
 assert.equal(observeWorkerRecoveryGate({},baseline).fixtureBindingsMatchBaseline,false);
 for(const value of ['true','unexpected']){
  assert.equal(observeWorkerRecoveryGate(baseline,{...baseline,[flag]:value}).activeFaultFlagsOff,false);
  assert.equal(observeWorkerRecoveryGate({...baseline,[flag]:value},baseline).baselineFaultFlagsOff,false);
 }
});
