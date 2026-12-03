import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runStay,runWisata,assertE1Payment,observeWisataRecovery} from './pm030-staging-e1.mjs';

const dates=['2027-02-21','2027-02-23'];
const identity={name:'Synthetic Protocol Test',email:'e1-runner@example.test'};
const vehicles=['HONDA_VARIO_125','NMAX'];
const rooms=['R0801','R0802'];
function checkoutMock(provider,id,primary,peers){
  const correlationId=provider+'-'+id;
  const addons=peers.map((peer,index)=>({provider:peer,itemId:correlationId+'-L'+(index+1),
    totalPrice:10000,state:'CONFIRMED',paymentState:'paid',voucher:{code:'V'+index}}));
  const totalPrice=primary+40000;
  const order={correlationId,paymentReference:'PAY-'+correlationId,paymentState:'paid',totalPrice,allocatedTotal:totalPrice,pendingAllocation:0};
  const confirmed={status:'CONFIRMED',order,addons};
  const lineRefund=line=>line.provider==='transport'?9000:10000;
  const refund=primary+addons.reduce((sum,line)=>sum+lineRefund(line),0);
  const cancelled={status:'CANCELLED',order:{...order,refundedTotal:refund,settlementReversedTotal:refund,primaryCancellation:{refundAmount:primary}},
    addons:addons.map(line=>({...line,voucher:null,state:'CANCELLED',refundAmount:lineRefund(line)}))};
  return {confirmed,cancelled,refund};
}

test('Stay E1 native lifecycle selects two audited rentals and two quota-one dates',async ()=>{
  const primary=20000,id='HB-0123456789ABCDEF';
  const expected=checkoutMock('STY',id,primary,['transport','transport','wisata','wisata']);
  let state='none',checkouts=0,cancels=0;
  async function stay(path,opts={}){
    if(path.startsWith('/rooms?'))return [{hotelId:'H08',roomId:'R0801',totalPrice:primary,unitsAvailable:['unpaid','paid'].includes(state)?1:2}];
    if(path.startsWith('/interop/rental/offers?'))return {vehicles:vehicles.map(id=>({id,unitsAvailable:state==='paid'?1:2,
      startDate:dates[0],endDate:'2027-02-24',totalPrice:10000,offerId:'offer-'+id,simulation:true}))};
    if(path.startsWith('/interop/origin/wisata-offer?')){
      const day=new URLSearchParams(path.split('?')[1]).get('date');
      return {offer:{resourceId:'66',provider:'wisata',startDate:day,endDate:day,quantity:1,expectedTotalPrice:10000,offerId:'offer-'+day}};
    }
    if(path==='/hotel-bookings'){state='unpaid';return {bookingId:id};}
    assert.equal(opts.headers['X-Booking-Email'],identity.email);
    if(path.endsWith('/origin-checkout')){
      if(opts.method==='POST'){
        assert.equal(opts.body.addons.length,4);
        assert.deepEqual(opts.body.addons.map(a=>a.resourceId),[...vehicles,'66','66']);
        state='paid';checkouts++;
      }
      return state==='cancelled'?expected.cancelled:expected.confirmed;
    }
    if(path.endsWith('/origin-cancel-all')){state='cancelled';cancels++;return expected.cancelled;}
    return {guestEmail:identity.email,guestName:identity.name,hotelId:'H08',roomId:'R0801',checkIn:dates[0],checkOut:'2027-02-24',
      status:state,totalPrice:primary,payment:{status:state==='unpaid'?'unpaid':'paid'}};
  }
  const evidence={};
  await runStay({stay,wisata:async()=>({remaining:state==='paid'?0:1}),date:dates[0],nextDate:dates[1],identity,evidence});
  assert.deepEqual([state,checkouts,cancels,evidence.restored,evidence.refund],['cancelled',2,2,true,expected.refund]);
});

test('Wisata E1 native lifecycle records two real fixture classes and cancellation replay',async ()=>{
  const primary=10000,id='WJ-TEST1234';
  const expected=checkoutMock('WIS',id,primary,['hotel','hotel','transport','transport']);
  let state='none',checkouts=0,cancels=0;
  const evidence={};
  async function wisata(path,opts={}){
    if(path.startsWith('/destinations/'))return {remaining:['PENDING','PAID'].includes(state)?0:1};
    if(path==='/auth/register')return {user:{email:identity.email,role:'user'},token:'test-opaque-auth'};
    assert.equal(opts.headers.Authorization,'Bearer test-opaque-auth');
    if(path==='/bookings'){
      if(opts.method==='POST'){state='PENDING';return {code:id};}
      return state==='none'?[]:[{code:id,destination_id:66,source:'web',name:identity.name,email:identity.email,visit_date:dates[0],qty:1,status:state,total:primary}];
    }
    if(path.includes('/addon-offers?')){
      const provider=path.split('=')[1];
      return {offers:(provider==='hotel'?rooms:vehicles).map(resourceId=>({provider,resourceId,totalPrice:10000,
        remaining:state==='PAID'?2:3,offerId:'offer-'+resourceId,period:{startDate:dates[0],endDate:'2027-02-22'}}))};
    }
    if(path.endsWith('/checkout')){
      assert.deepEqual(opts.body.addons.map(o=>o.offerId),[...rooms,...vehicles].map(id=>'offer-'+id));
      state='PAID';checkouts++;return expected.confirmed;
    }
    if(path.endsWith('/basket/cancel')){state='REFUNDED';cancels++;return expected.cancelled;}
    assert.ok(path.endsWith('/addons'));
    return state==='REFUNDED'?expected.cancelled:expected.confirmed;
  }
  await runWisata({wisata,date:dates[0],identity,evidence});
  assert.deepEqual([state,checkouts,cancels,evidence.restored,evidence.refund],['REFUNDED',2,2,true,expected.refund]);
});

test('receipt rejects duplicated voucher and a different payment reference',()=>{
  const id='WJ-TEST1234',peers=['hotel','hotel','transport','transport'];
  const {confirmed}=checkoutMock('WIS',id,10000,peers);
  const offers=peers.map(provider=>({provider,total:10000}));
  const changed=structuredClone(confirmed);
  changed.addons[1].voucher=changed.addons[0].voucher;
  assert.throws(()=>assertE1Payment(changed,'WIS',id,10000,offers),{code:'ERR_ASSERTION'});
  changed.order.paymentReference='PAY-DIFFERENT';
  assert.throws(()=>assertE1Payment(changed,'WIS',id,10000,offers),{code:'ERR_ASSERTION'});
});

test('Wisata E6 accepts only a persisted scheduled attempt and unchanged holds/payment',async ()=>{
  const reference='PAY-WIS-WJ-TEST1234';
  const first={itemId:'WIS-WJ-TEST1234-L1',provider:'hotel',state:'CONFIRM_UNKNOWN',holdId:'LH-1',errorCode:'OUTCOME_UNKNOWN',totalPrice:10000};
  const second={itemId:'WIS-WJ-TEST1234-L2',provider:'hotel',state:'CONFIRMED',holdId:'LH-2',voucher:{code:'same-voucher'}};
  const initial={status:'UNKNOWN',order:{paymentReference:reference,paymentState:'paid',pendingAllocation:10000},addons:[first,second]};
  const done={status:'CONFIRMED',order:{paymentReference:reference,totalPrice:30000,allocatedTotal:30000,pendingAllocation:0},addons:[{...first,state:'CONFIRMED'},second]};
  let checks=0;
  const state=async()=>++checks<3?{state:'pending',attempts:0,deadlineMs:5}:{state:'done',attempts:1,deadlineMs:5};
  const recovered=await observeWisataRecovery(initial,async()=>done,state,()=>true,async()=>{});
  assert.equal(checks,3);
  assert.equal(recovered.attempts,1);
  const changed={...done,addons:[{...first,holdId:'LH-NEW'},second]};
  await assert.rejects(observeWisataRecovery(initial,async()=>changed,state,()=>true,async()=>{}),{code:'ERR_ASSERTION'});
});
