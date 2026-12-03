// Included in addon_interop: reuse the scoped provider client and validated cached offers.
use worker::D1Database;
use super::{d1val,d1num};
// Explicit prepaid wire method; stored method is the pickup option snapshot for the existing atomic D1 guard.
const ORIGIN_PREPAID_METHOD:&str="simulated_prepaid";
fn origin_now()->i64{js_sys::Date::now() as i64}
pub(crate) fn origin_enabled(env:&Env)->bool{env.var("RENTAL_ORIGIN_CHECKOUT_ENABLED").ok().is_some_and(|v|v.to_string()=="true")}
#[derive(Deserialize,Serialize)] struct OriginOrder{booking_id:String,fingerprint:String,reference:String,method:String,rental_total:i64,total:i64,state:String,payment_state:String,owner:Option<String>,updated_ms:i64}
// Used only after the exact Wisata confirmation has returned durable paid proof.
fn staging_e6_scope(scope:&str, host:&str, enabled:&str, approved_booking:&str, booking:&str)->bool{
 scope=="staging"&&host=="jogjatrans-interop-02.jogjawisata.workers.dev"&&enabled=="true"
  &&approved_booking==booking&&booking.strip_prefix("RT-").is_some_and(|suffix|
    suffix.len()==10&&suffix.bytes().all(|c|c.is_ascii_digit()||(b'A'..=b'F').contains(&c)))
}
fn staging_e6_response_loss(env:&Env,host:&str,b:&super::RentalBookingRow,i:&OriginItem,o:&Offer)->bool{
 let setting=|key|env.var(key).ok().map(|value|value.to_string()).unwrap_or_default();
 staging_e6_scope(&setting("BOOKING_EVENT_SCOPE"),host,&setting("RENTAL_ORIGIN_STAGING_E6_ENABLED"),
  &setting("RENTAL_ORIGIN_STAGING_E6_BOOKING_ID"),&b.booking_id)
  &&b.customer_name.strip_prefix("PM030-TRN-E6-").is_some_and(|run|
    (1..=20).contains(&run.len())&&run.bytes().all(|c|c.is_ascii_digit()))
  &&b.customer_phone=="080000000000"
  &&matches!(b.vehicle_id.as_str(),"HONDA_VARIO_125"|"NMAX"|"SCOOPY")
  &&o.partner==Partner::Wisata&&o.resource_id=="66"
  &&i.item_id==format!("TRN-{}-L2",b.booking_id)
}
#[cfg(test)]
#[test]
fn staging_e6_scope_rejects_production_and_unrelated_bookings(){
 let stage="jogjatrans-interop-02.jogjawisata.workers.dev";
 let booking="RT-01ABCDEF23";
 assert!(staging_e6_scope("staging",stage,"true",booking,booking));
 assert!(!staging_e6_scope("production",stage,"true",booking,booking));
 assert!(!staging_e6_scope("staging","jogjatrans-service.workers.dev","true",booking,booking));
 assert!(!staging_e6_scope("staging",stage,"false",booking,booking));
 assert!(!staging_e6_scope("staging",stage,"true",booking,"RT-01ABCDEF24"));
 assert!(!staging_e6_scope("staging",stage,"true","RT-123","RT-123"));
}
#[derive(Deserialize,Serialize)] struct OriginItem{item_id:String,offer_json:String,state:String,hold_id:Option<String>,expires_ms:Option<i64>,voucher_code:Option<String>,error_code:Option<String>}
#[derive(Deserialize,Serialize)] #[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginPick{provider:Partner,offer_key:String,expected_total_price:u64}
#[derive(Deserialize)] #[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginInput{consent:bool,method:String,email:Option<String>,addons:Vec<OriginPick>,retry_from:Option<String>,review_consent:Option<bool>}
#[derive(Deserialize)] struct OriginRefund{item_id:String,amount:i64,reference:String}
#[derive(Deserialize)] #[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginRefundInput{consent:bool,item_ids:Vec<String>}
async fn origin_refunds(db:&D1Database,id:&str)->Outcome<Vec<OriginRefund>>{
 db.prepare("SELECT item_id,amount,reference FROM rental_origin_refunds WHERE booking_id=?1").bind(&[d1val(id)]).map_err(origin_err)?.all().await.map_err(origin_err)?.results::<OriginRefund>().map_err(origin_err)
}
fn origin_review_enabled(env:&Env)->bool{env.var("RENTAL_ORIGIN_REVIEW_RETRY_ENABLED").ok().is_some_and(|v|v.to_string()=="true")&&env.var("INTEROP_CORRELATION_ENABLED").ok().is_some_and(|v|v.to_string()=="true")}
fn origin_review_safe(r:&OriginOrder,items:&[OriginItem])->bool{r.state=="REVIEW_REQUIRED"&&r.payment_state=="unpaid"&&r.owner.is_none()&&items.iter().all(|i|matches!(i.state.as_str(),"HOLD_FAILED"|"RELEASED"))}
async fn origin_review_ready(db:&D1Database)->bool{
 db.prepare("SELECT prior_reference FROM rental_origin_review_history LIMIT 1").first::<Value>(None).await.is_ok()&&db.prepare("SELECT observed_total FROM rental_origin_review_prices LIMIT 1").first::<Value>(None).await.is_ok()
}
async fn origin_review_prices(db:&D1Database,id:&str)->Vec<Value>{
 match db.prepare("SELECT * FROM rental_origin_review_prices WHERE booking_id=?1").bind(&[d1val(id)]){Ok(s)=>match s.all().await{Ok(r)=>r.results::<Value>().unwrap_or_default(),Err(_)=>vec![]},Err(_)=>vec![]}
}
async fn origin_review_replay(db:&D1Database,id:&str,from:&str,r:&OriginOrder,fp:&str)->Option<bool>{
 let row=db.prepare("SELECT new_reference FROM rental_origin_review_history WHERE booking_id=?1 AND prior_reference=?2").bind(&[d1val(id),d1val(from)]).ok()?.first::<Value>(None).await.ok()??;
 Some(row["new_reference"]==r.reference&&r.fingerprint==fp)
}
fn origin_err(e:worker::Error)->Failure{let _=e;Failure::Unknown}
async fn origin_load(db:&D1Database,id:&str)->worker::Result<Option<OriginOrder>>{
 db.prepare("SELECT * FROM rental_origin_orders WHERE booking_id=?1").bind(&[d1val(id)])?.first::<OriginOrder>(None).await
}
pub(crate) async fn origin_exists(db:&D1Database,id:&str)->worker::Result<bool>{Ok(origin_load(db,id).await?.is_some())}
async fn origin_items(db:&D1Database,id:&str)->worker::Result<Vec<OriginItem>>{
 db.prepare("SELECT * FROM rental_origin_items WHERE booking_id=?1 ORDER BY item_id").bind(&[d1val(id)])?.all().await?.results::<OriginItem>()
}
fn origin_offer(i:&OriginItem)->Outcome<Offer>{serde_json::from_str(&i.offer_json).map_err(|_|Failure::Unknown)}
fn canonical_line_id(s:&str)->bool{
 if let Some((parent,line))=s.rsplit_once("-L"){
  parent.starts_with("TRN-")&&(8..=56).contains(&parent.len())&&parent.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')&&matches!(line,"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9")
 }else{false}
}
fn origin_correlation(id:&str)->Outcome<String>{
 let value=format!("TRN-{id}");
 if !(8..=56).contains(&value.len())||!value.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'){return Err(Failure::InvalidInput);}
 Ok(value)
}
fn origin_line_correlation(i:&OriginItem)->Option<&str>{if canonical_line_id(&i.item_id){i.item_id.rsplit_once("-L").map(|(c,_)|c)}else{None}}
fn origin_ref(i:&OriginItem)->String{if canonical_line_id(&i.item_id){i.item_id.clone()}else{format!("JTB-{}",&i.item_id[..40])}}
fn origin_key(i:&OriginItem,action:&str)->String{
 if canonical_line_id(&i.item_id){let suffix=match action{"hold"=>"HOLD","confirm"=>"CONF","release"=>"REL","cancel"=>"CANC",_=>action};format!("{}-{suffix}",i.item_id)}
 else{format!("{action}-{}",&i.item_id[..40])}
}
// For unpaid compensation only, validate identity using the actual held price.
// Never use this relaxed check to confirm paid services or authorize a refund.
fn origin_unpaid_snapshot(p:Partner,d:Value,id:Option<&str>,external:&str,o:&Offer)->Outcome<Value>{
 let price=d["totalPrice"].as_u64().filter(|v|*v<=1_000_000_000).ok_or(Failure::Unknown)?;
 if d["paymentState"]!="unpaid"||!d["payment"].is_null()||!matches!(d["reservationState"].as_str(),Some("awaiting_payment"|"cancelled"|"expired")){return Err(Failure::Unknown);}
 let mut actual=o.clone();actual.total_price=price;
 snapshot(p,d,id,external,&actual)
}
async fn origin_unpaid_get(c:&Client<'_>,h:&str,i:&OriginItem,o:&Offer)->Outcome<Value>{
 let d=c.request(Method::Get,&format!("/holds/{h}"),&[],None,None).await?;
 origin_unpaid_snapshot(o.partner,d,Some(h),&origin_ref(i),o)
}
fn origin_paid(d:&Value,r:&OriginOrder,o:&Offer)->bool{
 d["reservationState"]=="reserved"&&d["paymentState"]=="paid"&&d["payment"]["method"]=="simulated"&&d["payment"]["reference"]==r.reference&&d["payment"]["amount"].as_u64()==Some(o.total_price)&&d["voucher"]["code"].as_str().is_some_and(|s|valid_id(s,100))
}
pub(crate) async fn origin_public(db:&D1Database,id:&str)->worker::Result<Value>{
 origin_view(db,id).await.map_err(|_|worker::Error::RustError("Origin basket unavailable".into()))
}
async fn origin_view(db:&D1Database,id:&str)->Outcome<Value>{
 let Some(r)=origin_load(db,id).await.map_err(origin_err)? else{return Ok(json!({"status":"NONE","orderStatus":"draft","order":null,"addons":[]}));};
 let mut allocated=if r.payment_state=="paid"{r.rental_total}else{0};
 let refunds=origin_refunds(db,id).await?;
 let cancellations=origin_cancellations(db,id).await?;
 let primary=origin_primary_cancellation(db,id).await?;
 let primary_refund=primary.as_ref().filter(|p|p.state=="done").and_then(|p|p.refund_amount).unwrap_or(0);
 allocated-=primary_refund;
 let reversed:i64=primary_refund+cancellations.iter().filter(|x|x.state=="done").map(|x|x.refund_amount.unwrap_or(0)).sum::<i64>();
 let refunded_total:i64=refunds.iter().map(|v|v.amount).sum::<i64>()+reversed;
 let mut items=Vec::new();let observed=origin_review_prices(db,id).await;
 for i in origin_items(db,id).await.map_err(origin_err)?{
  let o=origin_offer(&i)?;
  if i.state=="CONFIRMED"{allocated+=o.total_price as i64;}
  let refund=refunds.iter().find(|v|v.item_id==i.item_id);
  let mut line=json!({"itemId":i.item_id,"provider":o.partner.name(),"name":o.name,"state":i.state,"totalPrice":o.total_price,"voucherCode":i.voucher_code,"errorCode":i.error_code,"paymentState":if refund.is_some(){"refunded"}else if i.state=="CONFIRMED"{"paid"}else if i.state=="CONFIRM_FAILED"{"unpaid"}else if r.payment_state=="paid"{"unknown"}else{"unpaid"},"refund":refund.map(|v|json!({"amount":v.amount,"reference":v.reference})),"refundEligible":refund.is_none()&&r.payment_state=="paid"&&r.owner.is_none()&&matches!(r.state.as_str(),"PARTIAL"|"UNKNOWN")&&i.state=="CONFIRM_FAILED"&&i.hold_id.is_some()});
  if let Some(price)=observed.iter().find(|x|x["item_id"]==i.item_id).and_then(|x|x["observed_total"].as_u64()).filter(|v|*v!=o.total_price){line["observedTotalPrice"]=json!(price);}
  if let Some(c)=cancellations.iter().find(|x|x.item_id==i.item_id){
   line["cancellationState"]=json!(c.state);line["cancellationError"]=json!(c.error_code);
   if c.state=="done"{let amount=c.refund_amount.ok_or(Failure::Unknown)?;allocated-=amount;line["state"]=json!("CANCELLED");line["reservationState"]=json!("cancelled");line["paymentState"]=json!(c.payment_state);line["refund"]=json!({"amount":amount,"reference":c.reference});line["refundState"]=json!(if amount>0{"done"}else{"none"});line["settlementState"]=json!(if amount>0{"reversed"}else{"allocated"});line["settlementReversedAmount"]=json!(amount);line["voucherCode"]=Value::Null;line["refundEligible"]=json!(false);}
   else if c.armed!=0&&c.state!="done"{line["voucherCode"]=Value::Null;}
  }
  line["canonical"]=canonical_line(&line,cancellations.iter().find(|x|x.item_id==i.item_id));
  items.push(line);
 }
 let status=if primary.as_ref().is_some_and(|p|p.state=="done"){"CANCELLED"}else if primary.as_ref().is_some_and(|p|p.state!="done"){"CANCEL_PENDING"}else if cancellations.iter().any(|x|x.armed!=0&&x.state!="done"){"CANCEL_PENDING"}else if cancellations.iter().any(|x|x.state=="done"){"PARTIALLY_FULFILLED"}else{r.state.as_str()};
 let order_status=canonical_order_status(status,&items);
 let canonical_payment=if refunded_total>0{if refunded_total==r.total{"refunded"}else{"partially_refunded"}}else{r.payment_state.as_str()};
 let canonical_cancel=if r.state=="CANCELLED"||primary.as_ref().is_some_and(|p|p.state=="done"){"done"}else if primary.is_some()||cancellations.iter().any(|c|!matches!(c.state.as_str(),"done"|"rejected")){"requested"}else if cancellations.iter().any(|c|c.state=="done"){"done"}else if !cancellations.is_empty(){"rejected"}else{"none"};
 Ok(json!({"status":status,"orderStatus":order_status,"order":{"id":r.booking_id,"correlationId":r.reference.strip_prefix("PAY-").filter(|x|x.starts_with("TRN-")),"canonical":{"orderStatus":order_status,"paymentState":canonical_payment,"settlementState":if reversed>0{Some("reversed")}else if r.payment_state=="paid"&&r.total==allocated+refunded_total{Some("allocated")}else{None},"cancellationState":canonical_cancel,"refundState":if status=="CANCEL_PENDING"{"pending"}else if refunded_total>0{"done"}else{"none"}},"simulation":true,"rentalTotal":r.rental_total,"totalPrice":r.total,"method":ORIGIN_PREPAID_METHOD,"paymentTiming":"prepaid","paymentState":r.payment_state,"paymentReference":if r.payment_state=="paid"{Some(r.reference)}else{None},"allocatedTotal":allocated,"pendingAllocation":if r.payment_state=="paid"{r.total-allocated-refunded_total}else{0},"refundedTotal":refunded_total,"settlementReversedTotal":reversed,"primaryCancellation":primary.as_ref().map(|p|json!({"state":p.state,"reference":p.reference,"refundAmount":p.refund_amount,"paymentState":p.payment_state,"errorCode":p.error_code})),"netPaid":if r.payment_state=="paid"{r.total-refunded_total}else{0},"processing":r.owner.is_some(),"recoveryAvailable":r.owner.is_none()||origin_now()-r.updated_ms>300000},"addons":items}))
}
async fn origin_change(db:&D1Database,id:&str,owner:&str,i:&OriginItem,state:&str,hold:Option<&str>,expiry:Option<i64>,voucher:Option<&str>,code:Option<&str>)->Outcome<()>{
 let opt=|x:Option<&str>|x.map(d1val).unwrap_or(JsValue::NULL);
 let stmts=vec![
 db.prepare("UPDATE rental_origin_orders SET updated_ms=?1 WHERE booking_id=?2 AND owner=?3").bind(&[d1num(origin_now()),d1val(id),d1val(owner)]).map_err(origin_err)?,
 db.prepare("UPDATE rental_origin_items SET state=?1,hold_id=COALESCE(?2,hold_id),expires_ms=COALESCE(?3,expires_ms),voucher_code=?4,error_code=?5 WHERE booking_id=?6 AND item_id=?7 AND state!='CONFIRMED' AND EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?6 AND owner=?8)").bind(&[d1val(state),opt(hold),expiry.map(d1num).unwrap_or(JsValue::NULL),opt(voucher),opt(code),d1val(id),d1val(&i.item_id),d1val(owner)]).map_err(origin_err)?];
 db.batch(stmts).await.map_err(origin_err)?;
 let r=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::Unknown)?;
 if r.owner.as_deref()!=Some(owner){return Err(Failure::Unknown);}Ok(())
}
async fn origin_finish(db:&D1Database,id:&str,owner:&str,state:&str)->Outcome<Value>{
 let r=db.prepare("UPDATE rental_origin_orders SET state=?1,owner=NULL,updated_ms=?2 WHERE booking_id=?3 AND owner=?4 RETURNING *").bind(&[d1val(state),d1num(origin_now()),d1val(id),d1val(owner)]).map_err(origin_err)?.first::<OriginOrder>(None).await.map_err(origin_err)?;
 if r.is_none(){return Err(Failure::Unknown);}origin_view(db,id).await
}
async fn origin_abort(db:&D1Database,env:&Env,host:&str,id:&str,owner:&str)->Outcome<Value>{
 let mut items=origin_items(db,id).await.map_err(origin_err)?;items.reverse();
 for i in &items{
  if i.state!="HELD"{continue;}
  let o=origin_offer(i)?;let h=i.hold_id.as_deref().ok_or(Failure::Unknown)?;
  origin_change(db,id,owner,i,"RELEASE_PENDING",None,None,None,None).await?;
  let d=match Client::new(env,o.partner,host){Ok(c)=>{let c=c.with_trace(origin_line_correlation(i));let _=c.request(Method::Post,&format!("/holds/{h}/release"),&[],Some(&origin_key(i,"release")),None).await;origin_unpaid_get(&c,h,i,&o).await},Err(e)=>Err(e)};
  let ok=d.as_ref().is_ok_and(|v|matches!(v["reservationState"].as_str(),Some("cancelled"|"expired"))&&v["paymentState"]=="unpaid"&&v["payment"].is_null());
  origin_change(db,id,owner,i,if ok{"RELEASED"}else{"RELEASE_UNKNOWN"},None,None,None,i.error_code.as_deref()).await?;
 }
 for i in origin_items(db,id).await.map_err(origin_err)?{if i.state=="NOT_STARTED"{origin_change(db,id,owner,&i,"HOLD_FAILED",None,None,None,Some("NOT_DISPATCHED")).await?;}}
 let uncertain=origin_items(db,id).await.map_err(origin_err)?.iter().any(|i|matches!(i.state.as_str(),"HOLD_IN_FLIGHT"|"HOLD_UNKNOWN"|"HELD"|"RELEASE_PENDING"|"RELEASE_UNKNOWN"));
 origin_finish(db,id,owner,if uncertain{"UNKNOWN_BEFORE_PAYMENT"}else{"REVIEW_REQUIRED"}).await
}
async fn origin_checkout(db:&D1Database,env:&Env,host:&str,b:&super::RentalBookingRow,token:&str,mut input:OriginInput)->Outcome<Value>{
 let id=&b.booking_id;
 if !input.consent||!(input.method==ORIGIN_PREPAID_METHOD||super::rental_payment_method_valid(&input.method))||(input.addons.is_empty()&&input.retry_from.is_none())||input.addons.len()>6{return Err(Failure::InvalidInput);}
 input.addons.sort_by_key(|p|format!("{}:{}",p.provider.name(),p.offer_key));
 if input.addons.windows(2).any(|w|w[0].provider==w[1].provider&&w[0].offer_key==w[1].offer_key){return Err(Failure::InvalidInput);}
 let fingerprint=digest(&format!("{}:{}:{}",input.method,serde_json::to_string(&input.addons).map_err(|_|Failure::InvalidInput)?,input.email.as_deref().unwrap_or("")));
 let from=input.retry_from.as_deref();
 if from.is_some_and(|s|s.len()<8||!valid_id(s,64)||input.review_consent!=Some(true)){return Err(Failure::Rejected(400,"REVIEW_CONSENT_REQUIRED".into()));}
 let previous=origin_load(db,id).await.map_err(origin_err)?;let mut retry=false;let mut previous_items=vec![];
 if let Some(r)=&previous{
  if let Some(from)=from{
   if let Some(same)=origin_review_replay(db,id,from,r,&fingerprint).await{if same{return origin_view(db,id).await;}return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}
   previous_items=origin_items(db,id).await.map_err(origin_err)?;
   if !origin_review_enabled(env)||!origin_review_ready(db).await||r.reference!=from||!origin_review_safe(r,&previous_items){return Err(Failure::Rejected(409,"REVIEW_NOT_ELIGIBLE".into()));}
   retry=true;
  }else{if r.fingerprint!=fingerprint{return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}return origin_view(db,id).await;}
 }else if from.is_some(){return Err(Failure::Rejected(409,"REVIEW_NOT_ELIGIBLE".into()));}
 // Legacy pickup-method requests can only return an exact existing replay above.
 if input.method!=ORIGIN_PREPAID_METHOD{return Err(Failure::Rejected(400,"PREPAID_METHOD_REQUIRED".into()));}
 let pickup_method=super::rental_options_row(db,id).await.map_err(origin_err)?.filter(|o|o.payment_status=="unpaid"&&super::rental_payment_method_valid(&o.payment_method)).ok_or(Failure::NotReady)?.payment_method;
 if origin_review_enabled(env)&&!origin_review_ready(db).await{return Err(Failure::NotReady);}
 if db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name='rental_origin_pay_v3'").first::<Value>(None).await.map_err(origin_err)?.is_none(){return Err(Failure::NotReady);}
 // New baskets only: existing orders must still be recoverable and replayable.
 if [Partner::Hotel,Partner::Wisata].iter().any(|p|input.addons.iter().filter(|x|x.provider==*p).count()>3){return Err(Failure::InvalidInput);}
 if !origin_enabled(env)||!matches!(b.status.as_str(),"recorded"|"contacted"|"confirmed"){return Err(Failure::NotReady);}
 let correlation=if env.var("INTEROP_CORRELATION_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){
 let code=if retry{let count=db.prepare("SELECT COUNT(*) n FROM rental_origin_review_history WHERE booking_id=?1").bind(&[d1val(id)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?.and_then(|v|v["n"].as_u64()).ok_or(Failure::Unknown)?;format!("{id}-R{}",count+2)}else{id.to_owned()};
 Some(origin_correlation(&code)?)
 }else{None};
 let journal=Journal::new(db);let mut offers=Vec::new();let mut total=b.total_price;
 for p in &input.addons{
  if journal.find(id,token,p.provider).await?.is_some(){return Err(Failure::Rejected(409,"LEGACY_ADDON_EXISTS".into()));}
  let o=journal.selected(id,token,p.provider,&p.offer_key).await?;
  if o.total_price!=p.expected_total_price{return Err(Failure::Rejected(409,"OFFER_CHANGED".into()));}
  if o.total_price>1_000_000_000||o.selection.start<b.start_date||o.selection.end>b.end_date{return Err(Failure::InvalidInput);}
  let c=Client::new(env,p.provider,host)?.with_trace(correlation.as_deref());let cap=c.request(Method::Get,"/capabilities",&[],None,None).await?;ready(p.provider,&cap)?;
  if cap["paymentSupported"]!=true||cap["paymentMode"]!="simulated"{return Err(Failure::NotReady);}
  hold_body(&o,"JTB-validation-0123456789",&b.customer_name,Some(&b.customer_phone),input.email.as_deref(),true)?;
  total+=o.total_price as i64;offers.push(o);
 }
 let owner=super::Uuid::new_v4().to_string();

 let reference=correlation.as_ref().map(|x|format!("PAY-{x}")).unwrap_or_else(||format!("PAY-{}",&digest(&format!("trans-origin:{id}"))[..48]));
 let mut stmts=if retry{
 let old=previous.as_ref().ok_or(Failure::Unknown)?;let from=from.ok_or(Failure::Unknown)?;
 let old_json=serde_json::to_string(old).map_err(|_|Failure::Unknown)?;let items_json=serde_json::to_string(&previous_items).map_err(|_|Failure::Unknown)?;let prices_json=serde_json::to_string(&origin_review_prices(db,id).await).map_err(|_|Failure::Unknown)?;
 vec![
 db.prepare("UPDATE rental_origin_orders SET owner=?1,updated_ms=?2 WHERE booking_id=?3 AND reference=?4 AND updated_ms=?5 AND state='REVIEW_REQUIRED' AND payment_state='unpaid' AND owner IS NULL AND EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id WHERE b.booking_id=?3 AND b.access_token=?6 AND b.status IN ('recorded','contacted','confirmed') AND b.total_price=?7 AND o.payment_status='unpaid' AND o.payment_method=?8) AND NOT EXISTS(SELECT 1 FROM rental_origin_items WHERE booking_id=?3 AND state NOT IN ('RELEASED','HOLD_FAILED')) AND NOT EXISTS(SELECT 1 FROM rental_origin_refunds WHERE booking_id=?3) AND NOT EXISTS(SELECT 1 FROM rental_origin_cancellations WHERE booking_id=?3) AND NOT EXISTS(SELECT 1 FROM rental_origin_primary_cancellations WHERE booking_id=?3) AND NOT EXISTS(SELECT 1 FROM rental_origin_recovery WHERE booking_id=?3)").bind(&[d1val(&owner),d1num(origin_now()),d1val(id),d1val(from),d1num(old.updated_ms),d1val(token),d1num(b.total_price),d1val(&pickup_method)]).map_err(origin_err)?,
 db.prepare("INSERT INTO rental_origin_review_history(booking_id,prior_reference,new_reference,order_snapshot,item_snapshot,price_snapshot,created_ms) SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?8)").bind(&[d1val(id),d1val(from),d1val(&reference),d1val(&old_json),d1val(&items_json),d1val(&prices_json),d1num(origin_now()),d1val(&owner)]).map_err(origin_err)?,
 db.prepare("DELETE FROM rental_origin_review_prices WHERE booking_id=?1 AND EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?2)").bind(&[d1val(id),d1val(&owner)]).map_err(origin_err)?,
 db.prepare("DELETE FROM rental_origin_items WHERE booking_id=?1 AND EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?2)").bind(&[d1val(id),d1val(&owner)]).map_err(origin_err)?,
 db.prepare("UPDATE rental_origin_orders SET fingerprint=?1,reference=?2,method=?3,rental_total=?4,total=?5,state='PREPARING' WHERE booking_id=?6 AND owner=?7").bind(&[d1val(&fingerprint),d1val(&reference),d1val(&pickup_method),d1num(b.total_price),d1num(total),d1val(id),d1val(&owner)]).map_err(origin_err)?
 ]
 }else{vec![db.prepare("INSERT INTO rental_origin_orders(booking_id,fingerprint,reference,method,rental_total,total,state,owner,updated_ms) SELECT b.booking_id,?2,?3,?4,b.total_price,?5,'PREPARING',?6,?7 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id WHERE b.booking_id=?1 AND b.access_token=?8 AND b.status IN ('recorded','contacted','confirmed') AND o.payment_status='unpaid' AND o.payment_method=?4 AND NOT EXISTS(SELECT 1 FROM interop_holds WHERE booking_id=b.booking_id) AND NOT EXISTS(SELECT 1 FROM rental_addon_orders WHERE booking_id=b.booking_id) ON CONFLICT DO NOTHING").bind(&[d1val(id),d1val(&fingerprint),d1val(&reference),d1val(&pickup_method),d1num(total),d1val(&owner),d1num(origin_now()),d1val(token)]).map_err(origin_err)?]};
 for (idx,o) in offers.iter().enumerate(){
  let item=correlation.as_ref().map(|c|format!("{c}-L{}",idx+1)).unwrap_or_else(||format!("{:02}{}",idx,&digest(&format!("{}:{}:{}",id,o.partner.name(),o.id))[..62]));
  stmts.push(db.prepare("INSERT INTO rental_origin_items(booking_id,item_id,offer_json,state) SELECT ?1,?2,?3,'NOT_STARTED' WHERE EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?4)").bind(&[d1val(id),d1val(&item),d1val(&serde_json::to_string(o).map_err(|_|Failure::Unknown)?),d1val(&owner)]).map_err(origin_err)?);
 }
 db.batch(stmts).await.map_err(origin_err)?;
 let r=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::Rejected(409,"BASKET_CONFLICT".into()))?;
 if r.fingerprint!=fingerprint{return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}
 if r.owner.as_deref()!=Some(owner.as_str()){
  if retry&&origin_review_replay(db,id,from.unwrap_or(""),&r,&fingerprint).await!=Some(true){return Err(Failure::Rejected(409,"REVIEW_NOT_ELIGIBLE".into()));}
  return origin_view(db,id).await;
 }
 for i in origin_items(db,id).await.map_err(origin_err)?{
  let o=origin_offer(&i)?;let c=Client::new(env,o.partner,host)?.with_trace(origin_line_correlation(&i));
  origin_change(db,id,&owner,&i,"HOLD_IN_FLIGHT",None,None,None,None).await?;
  let body=hold_body(&o,&origin_ref(&i),&b.customer_name,Some(&b.customer_phone),input.email.as_deref(),true)?;
  match c.request(Method::Post,"/holds",&[],Some(&origin_key(&i,"hold")),Some(body)).await.and_then(|d|origin_unpaid_snapshot(o.partner,d,None,&origin_ref(&i),&o)){
   Ok(d) if d["reservationState"]=="awaiting_payment"=>{
    let h=field(&d,"holdId")?;let expiry=js_sys::Date::parse(field(&d,"expiresAt")?) as i64;
    let reason=if d["totalPrice"].as_u64()!=Some(o.total_price){Some("OFFER_CHANGED")}else if expiry<=origin_now()+30000{Some("HOLD_EXPIRED")}else{None};
    origin_change(db,id,&owner,&i,"HELD",Some(h),Some(expiry),None,reason).await?;
    if reason==Some("OFFER_CHANGED")&&origin_review_enabled(env){
     let amount=d["totalPrice"].as_i64().ok_or(Failure::Unknown)?;
     db.prepare("INSERT INTO rental_origin_review_prices(booking_id,item_id,observed_total) SELECT ?1,?2,?3 WHERE EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?4) ON CONFLICT(booking_id,item_id) DO UPDATE SET observed_total=excluded.observed_total").bind(&[d1val(id),d1val(&i.item_id),d1num(amount),d1val(&owner)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
    }
    if reason.is_some(){return origin_abort(db,env,host,id,&owner).await;}
   },
   Err(Failure::Rejected(status,code)) if definitely_no_hold(status,&code)=>{
    origin_change(db,id,&owner,&i,"HOLD_FAILED",None,None,None,Some(&code)).await?;
    return origin_abort(db,env,host,id,&owner).await;
   },
   _=>{origin_change(db,id,&owner,&i,"HOLD_UNKNOWN",None,None,None,Some("OUTCOME_UNKNOWN")).await?;return origin_abort(db,env,host,id,&owner).await;}
  }
 }
 let paid=db.prepare("UPDATE rental_origin_orders SET payment_state='paid',state='PAID_CONFIRMING',updated_ms=?1 WHERE booking_id=?2 AND owner=?3 AND payment_state='unpaid' RETURNING *").bind(&[d1num(origin_now()),d1val(id),d1val(&owner)]).map_err(origin_err)?.first::<OriginOrder>(None).await;
 let r=match paid{Ok(Some(r))=>r,Ok(None)=>return Err(Failure::Unknown),Err(_)=>{let current=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::Unknown)?;if current.owner.as_deref()==Some(owner.as_str())&&current.payment_state=="unpaid"{let receipt=db.prepare("SELECT payment_status FROM rental_booking_options WHERE booking_id=?1").bind(&[d1val(id)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?;if receipt.is_some_and(|v|v["payment_status"]=="unpaid"){return origin_abort(db,env,host,id,&owner).await;}}return Err(Failure::Unknown);}};
 for i in origin_items(db,id).await.map_err(origin_err)?{
  let o=origin_offer(&i)?;let h=i.hold_id.as_deref().ok_or(Failure::Unknown)?;
  let c=match Client::new(env,o.partner,host){Ok(c)=>c.with_trace(origin_line_correlation(&i)),Err(_)=>{origin_change(db,id,&owner,&i,"CONFIRM_UNKNOWN",None,None,None,Some("PROVIDER_UNAVAILABLE")).await?;continue;}};
  origin_change(db,id,&owner,&i,"CONFIRM_PENDING",None,None,None,None).await?;
  let path=format!("/holds/{h}/confirm");let body=json!({"payment":{"method":"simulated","reference":r.reference,"amount":o.total_price}});
  let mut d=c.request(Method::Post,&path,&[],Some(&origin_key(&i,"confirm")),Some(body)).await.and_then(|v|snapshot(o.partner,v,Some(h),&origin_ref(&i),&o));
  if d.as_ref().is_ok_and(|v|origin_paid(v,&r,&o))&&staging_e6_response_loss(env,host,b,&i,&o){
   origin_change(db,id,&owner,&i,"CONFIRM_UNKNOWN",None,None,None,Some("OUTCOME_UNKNOWN")).await?;
   continue;
  }
  if !d.as_ref().is_ok_and(|v|origin_paid(v,&r,&o)){d=c.status(h,&origin_ref(&i),&o).await;}
  if let Ok(v)=&d{if origin_paid(v,&r,&o){origin_change(db,id,&owner,&i,"CONFIRMED",None,None,v["voucher"]["code"].as_str(),None).await?;continue;}}
  let failed=d.as_ref().is_ok_and(|v|matches!(v["reservationState"].as_str(),Some("cancelled"|"expired"))&&v["paymentState"]=="unpaid"&&v["payment"].is_null());
  origin_change(db,id,&owner,&i,if failed{"CONFIRM_FAILED"}else{"CONFIRM_UNKNOWN"},None,None,None,Some("OUTCOME_UNKNOWN")).await?;
  // Continue confirming remaining independent paid holds.
 }
 let outcomes=origin_items(db,id).await.map_err(origin_err)?;
 let final_state=if outcomes.iter().all(|i|i.state=="CONFIRMED"){"CONFIRMED"}else if outcomes.iter().any(|i|i.state=="CONFIRM_UNKNOWN"){"UNKNOWN"}else{"PARTIAL"};
 origin_finish(db,id,&owner,final_state).await
}
async fn origin_reconcile(db:&D1Database,env:&Env,host:&str,id:&str)->Outcome<Value>{
 let Some(r)=origin_load(db,id).await.map_err(origin_err)? else{return origin_view(db,id).await;};
 if matches!(r.state.as_str(),"CONFIRMED"|"REVIEW_REQUIRED"|"CANCELLED")||r.owner.is_some()&&origin_now()-r.updated_ms<=300000{return origin_view(db,id).await;}
 let owner=super::Uuid::new_v4().to_string();
 let claimed=db.prepare("UPDATE rental_origin_orders SET owner=?1,state='RECOVERING',updated_ms=?2 WHERE booking_id=?3 AND owner IS ?4 AND updated_ms=?5 RETURNING *").bind(&[d1val(&owner),d1num(origin_now()),d1val(id),r.owner.as_deref().map(d1val).unwrap_or(JsValue::NULL),d1num(r.updated_ms)]).map_err(origin_err)?.first::<OriginOrder>(None).await.map_err(origin_err)?;
 if claimed.is_none(){return origin_view(db,id).await;}
 let refunded=origin_refunds(db,id).await?;
 for i in origin_items(db,id).await.map_err(origin_err)?{
  if refunded.iter().any(|v|v.item_id==i.item_id)||matches!(i.state.as_str(),"CONFIRMED"|"HOLD_FAILED"|"RELEASED"){continue;}
  let o=origin_offer(&i)?;
  let d=if let Some(h)=i.hold_id.as_deref(){match Client::new(env,o.partner,host){Ok(c)=>{let c=c.with_trace(origin_line_correlation(&i));if r.payment_state=="paid"{c.status(h,&origin_ref(&i),&o).await}else{origin_unpaid_get(&c,h,&i,&o).await}},Err(e)=>Err(e)}}else{Err(Failure::Unknown)};
  if let Ok(v)=&d{
   if r.payment_state=="paid"&&origin_paid(v,&r,&o){origin_change(db,id,&owner,&i,"CONFIRMED",None,None,v["voucher"]["code"].as_str(),None).await?;continue;}
   if matches!(v["reservationState"].as_str(),Some("cancelled"|"expired"))&&v["paymentState"]=="unpaid"&&v["payment"].is_null(){origin_change(db,id,&owner,&i,if r.payment_state=="paid"{"CONFIRM_FAILED"}else{"RELEASED"},None,None,None,None).await?;continue;}
  }
  origin_change(db,id,&owner,&i,if r.payment_state=="paid"{"CONFIRM_UNKNOWN"}else if i.state=="NOT_STARTED"{"HOLD_FAILED"}else{"HOLD_UNKNOWN"},None,None,None,None).await?;
 }
 let items=origin_items(db,id).await.map_err(origin_err)?;
 let state=if r.payment_state=="paid"{if items.iter().all(|i|i.state=="CONFIRMED"){"CONFIRMED"}else if items.iter().any(|i|i.state=="CONFIRM_UNKNOWN"){"UNKNOWN"}else if items.iter().any(|i|i.state=="CONFIRM_FAILED"){"PARTIAL"}else{"UNKNOWN"}}else if items.iter().all(|i|matches!(i.state.as_str(),"HOLD_FAILED"|"RELEASED")){"REVIEW_REQUIRED"}else{"UNKNOWN_BEFORE_PAYMENT"};
 origin_finish(db,id,&owner,state).await
}
async fn origin_refund(db:&D1Database,env:&Env,host:&str,id:&str,input:OriginRefundInput)->Outcome<Value>{
 if !input.consent||input.item_ids.is_empty()||input.item_ids.len()>6||input.item_ids.iter().any(|x|!valid_id(x,100))||input.item_ids.iter().collect::<std::collections::HashSet<_>>().len()!=input.item_ids.len(){return Err(Failure::InvalidInput);}
 let denied=||Failure::Rejected(409,"REFUND_NOT_ELIGIBLE".into());
 let r=origin_load(db,id).await.map_err(origin_err)?.ok_or_else(denied)?;
 if r.owner.is_some()||r.payment_state!="paid"||!matches!(r.state.as_str(),"PARTIAL"|"UNKNOWN"){return Err(denied());}
 let items=origin_items(db,id).await.map_err(origin_err)?;
 let existing=origin_refunds(db,id).await?;
 let mut fresh=Vec::new();
 for key in &input.item_ids{
  let i=items.iter().find(|i|&i.item_id==key).ok_or_else(denied)?;
  if existing.iter().any(|v|v.item_id==i.item_id){continue;}
  if i.state!="CONFIRM_FAILED"||i.hold_id.is_none(){return Err(denied());}
  fresh.push(i);
 }
 if fresh.is_empty(){return origin_view(db,id).await;}
 let owner=super::Uuid::new_v4().to_string();
 let claimed=db.prepare("UPDATE rental_origin_orders SET owner=?1,state='REFUND_VERIFYING',updated_ms=?2 WHERE booking_id=?3 AND owner IS NULL AND state=?4 AND payment_state='paid' AND updated_ms=?5 RETURNING *")
  .bind(&[d1val(&owner),d1num(origin_now()),d1val(id),d1val(&r.state),d1num(r.updated_ms)]).map_err(origin_err)?.first::<OriginOrder>(None).await.map_err(origin_err)?;
 if claimed.is_none(){return Err(denied());}
 let result:Outcome<()>=async{
  let mut stmts=Vec::new();
  for i in fresh{
   let o=origin_offer(i)?;
   let h=i.hold_id.as_deref().ok_or_else(denied)?;
   let d=Client::new(env,o.partner,host)?.with_trace(origin_line_correlation(i)).status(h,&origin_ref(i),&o).await?;
   if !matches!(d["reservationState"].as_str(),Some("cancelled"|"expired"))||d["paymentState"]!="unpaid"||!d["payment"].is_null(){return Err(denied());}
   let reference=format!("REF-{}",&digest(&format!("{id}:{}",i.item_id))[..48]);
   stmts.push(db.prepare("INSERT INTO rental_origin_refunds(booking_id,item_id,amount,reference) SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?5 AND state='REFUND_VERIFYING')")
    .bind(&[d1val(id),d1val(&i.item_id),d1num(o.total_price as i64),d1val(&reference),d1val(&owner)]).map_err(origin_err)?);
  }
  stmts.push(db.prepare("UPDATE rental_origin_orders SET state=?1,owner=NULL,updated_ms=?2 WHERE booking_id=?3 AND owner=?4")
   .bind(&[d1val(&r.state),d1num(origin_now()),d1val(id),d1val(&owner)]).map_err(origin_err)?);
  db.batch(stmts).await.map_err(origin_err)?;
  Ok(())
 }.await;
 if let Err(e)=result{
  let _=origin_finish(db,id,&owner,&r.state).await;
  return Err(e);
 }
 origin_view(db,id).await
}
pub(crate) async fn origin_route(mut req:Request,env:Env,id:&str,action:&str)->worker::Result<worker::Response>{
 let url=req.url()?;let host=url.host_str().unwrap_or_default();
 let token=req.headers().get("X-Booking-Token")?.unwrap_or_default();
 if token.len()<10||token.len()>256{return super::error(401,"TOKEN_REQUIRED","Kode akses diperlukan.");}
 if action!="status"&&action!="revisions"&&req.headers().get("Origin")?.as_deref()!=Some(url.origin().ascii_serialization().as_str()){return super::error(403,"INVALID_ORIGIN","Permintaan harus dari situs JogjaTrans.");}
 let db=env.d1("DB")?;
 let Some(b)=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 AND access_token=?2").bind(&[d1val(id),d1val(&token)])?.first::<super::RentalBookingRow>(None).await? else{return super::error(404,"NOT_FOUND","Booking atau kode akses tidak cocok.");};
 if action=="revisions"{return super::catalogue_revision_view(&env,&db,host).await;}
 let result=match action{
 "status"=>origin_view(&db,id).await,
 "reconcile"=>origin_reconcile(&db,&env,host,id).await,
 "cancel-all"=>{
  if !req.headers().get("Content-Type")?.is_some_and(|v|v.to_ascii_lowercase().starts_with("application/json")){return super::error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");}
  let raw=req.bytes().await?;if raw.len()>4096{return super::error(413,"TOO_LARGE","Permintaan terlalu besar.");}
  let Ok(input)=serde_json::from_slice::<OriginCancelAllInput>(&raw) else{return reply_error(Failure::InvalidInput);};
  origin_cancel_all(&db,&env,host,id,&token,input).await
 },
 "cancel"=>{
  if !req.headers().get("Content-Type")?.is_some_and(|v|v.to_ascii_lowercase().starts_with("application/json")){return super::error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");}
  let raw=req.bytes().await?;if raw.len()>4096{return super::error(413,"TOO_LARGE","Permintaan terlalu besar.");}
  let Ok(input)=serde_json::from_slice::<OriginRefundInput>(&raw) else{return reply_error(Failure::InvalidInput);};
  origin_cancel(&db,&env,host,id,input).await
 },
 "refund"=>{
  if !req.headers().get("Content-Type")?.is_some_and(|v|v.to_ascii_lowercase().starts_with("application/json")){return super::error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");}
  let raw=req.bytes().await?;if raw.len()>4096{return super::error(413,"TOO_LARGE","Permintaan terlalu besar.");}
  let Ok(input)=serde_json::from_slice::<OriginRefundInput>(&raw) else{return reply_error(Failure::InvalidInput);};
  origin_refund(&db,&env,host,id,input).await
 },
 "checkout"=>{
  if !req.headers().get("Content-Type")?.is_some_and(|v|v.to_ascii_lowercase().starts_with("application/json")){return super::error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");}
  let raw=req.bytes().await?;if raw.len()>8192{return super::error(413,"TOO_LARGE","Keranjang terlalu besar.");}
  let Ok(input)=serde_json::from_slice::<OriginInput>(&raw) else{return reply_error(Failure::InvalidInput);};
  origin_checkout(&db,&env,host,&b,&token,input).await
 },_=>Err(Failure::InvalidInput)};
 match result{Ok(mut v)=>{
  if origin_review_enabled(&env)&&v["status"]=="REVIEW_REQUIRED"&&origin_review_ready(&db).await{
   if let Some(r)=origin_load(&db,id).await?{if origin_review_safe(&r,&origin_items(&db,id).await?){v["order"]["reviewToken"]=json!(r.reference);}}
  }
  if env.var("RENTAL_ORIGIN_CANCEL_ENABLED").ok().is_some_and(|x|x.to_string()=="true")&&v["status"]=="REVIEW_REQUIRED"&&unpaid_cancel_eligible(&db,id,&token).await.unwrap_or(false){v["order"]["cancelAllEligible"]=json!(true);v["order"]["primaryRefundEstimate"]=json!(0);}
  if env.var("RENTAL_ORIGIN_CANCEL_ENABLED").ok().is_some_and(|x|x.to_string()=="true")&&v["status"]!="CANCELLED"&&origin_cancellation_eligible(&db,id).await.unwrap_or(false){
   let amount=if primary_cancel_eligible(&db,id).await.unwrap_or(false){super::interop_refund_percent(&env).map(|pct|b.total_price*pct/100)}else{None};
   v["order"]["cancelAllEligible"]=json!(amount.is_some());
   v["order"]["primaryRefundEstimate"]=json!(amount);
   if let Some(items)=v["addons"].as_array_mut(){for i in items{if i["state"]=="CONFIRMED"{i["cancelEligible"]=json!(true);}}}
  }
  worker::Response::from_json(&v)
 },Err(e)=>reply_error(e)}
}


#[derive(Deserialize)]
struct OriginCancellation{item_id:String,cancel_key:String,reference:String,state:String,armed:i64,refund_amount:Option<i64>,payment_state:Option<String>,error_code:Option<String>}
async fn origin_cancellations(db:&D1Database,id:&str)->Outcome<Vec<OriginCancellation>>{
 db.prepare("SELECT item_id,cancel_key,reference,state,armed,refund_amount,payment_state,error_code FROM rental_origin_cancellations WHERE booking_id=?1").bind(&[d1val(id)]).map_err(origin_err)?.all().await.map_err(origin_err)?.results::<OriginCancellation>().map_err(origin_err)
}
fn cancellation_proof(d:&Value,total:u64)->Option<(i64,&'static str)>{
 if d["reservationState"]!="cancelled"{return None;}
 let amount=d["refundAmount"].as_u64()?;
 if amount>total||amount>9_007_199_254_740_991_u64{return None;}
 let state=if amount==total{"refunded"}else if amount>0{"partially_refunded"}else{"paid"};
 if d["paymentState"]!=state{return None;}Some((amount as i64,state))
}
async fn save_origin_cancel(db:&D1Database,id:&str,iid:&str,owner:&str,state:&str,error:Option<&str>,proof:Option<(i64,&str)>,arm:bool)->Outcome<()>{
 let result=db.prepare("UPDATE rental_origin_cancellations SET state=?1,error_code=?2,refund_amount=?3,payment_state=?4,
   armed=CASE WHEN ?5=1 THEN 1 ELSE armed END,owner=?6,lease_until=?7 WHERE booking_id=?8 AND item_id=?9 AND owner=?10 RETURNING item_id")
   .bind(&[d1val(state),error.map(d1val).unwrap_or(JsValue::NULL),proof.map(|p|d1num(p.0)).unwrap_or(JsValue::NULL),proof.map(|p|d1val(p.1)).unwrap_or(JsValue::NULL),d1num(if arm{1}else{0}),if arm{d1val(owner)}else{JsValue::NULL},d1num(if arm{origin_now()+120000}else{0}),d1val(id),d1val(iid),d1val(owner)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?;
 if result.is_none(){return Err(Failure::Unknown);}Ok(())
}
async fn origin_cancellation_eligible(db:&D1Database,id:&str)->Outcome<bool>{
 let v=db.prepare("SELECT booking_id FROM rental_origin_orders o WHERE booking_id=?1 AND state IN ('CONFIRMED','PARTIAL') AND payment_state='paid' AND owner IS NULL AND NOT EXISTS(SELECT 1 FROM rental_origin_items i WHERE i.booking_id=o.booking_id AND NOT ((i.state='CONFIRMED' AND i.hold_id IS NOT NULL) OR (i.state='CONFIRM_FAILED' AND EXISTS(SELECT 1 FROM rental_origin_refunds f WHERE f.booking_id=i.booking_id AND f.item_id=i.item_id AND f.amount=json_extract(i.offer_json,'$.total_price')))))").bind(&[d1val(id)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?;
 Ok(v.is_some())
}
async fn origin_cancel(db:&D1Database,env:&Env,host:&str,id:&str,input:OriginRefundInput)->Outcome<Value>{
 if !env.var("RENTAL_ORIGIN_CANCEL_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){return Err(Failure::Disabled);}
 let ids=input.item_ids;
 if !input.consent||ids.is_empty()||ids.len()>6||ids.iter().enumerate().any(|(n,x)|!valid_id(x,100)||ids[..n].contains(x)){return Err(Failure::InvalidInput);}
 let r=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::NotReady)?;
 let items=origin_items(db,id).await.map_err(origin_err)?;
 if !origin_cancellation_eligible(db,id).await?||ids.iter().any(|x|!items.iter().any(|i|i.item_id==*x&&i.state=="CONFIRMED"&&i.hold_id.is_some())){return Err(Failure::Rejected(409,"CANCEL_NOT_READY".into()));}
 for iid in ids{
  let i=items.iter().find(|i|i.item_id==iid).ok_or(Failure::Unknown)?;
  let o=origin_offer(i)?;
  let h=i.hold_id.as_deref().ok_or(Failure::Unknown)?;
  let owner=uuid::Uuid::new_v4().to_string();
  let cancel_key=origin_key(i,"cancel");
  let reference=if canonical_line_id(&i.item_id){format!("REF-{}",&digest(&format!("cancel:{}",i.item_id))[..40])}else{format!("REF-{}",&i.item_id[..40])};
  let at=origin_now();
  db.prepare("INSERT INTO rental_origin_cancellations(booking_id,item_id,cancel_key,reference,state)
   SELECT ?1,?2,?3,?4,'requested' WHERE EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND state IN ('CONFIRMED','PARTIAL') AND payment_state='paid' AND owner IS NULL) ON CONFLICT(booking_id,item_id) DO NOTHING")
   .bind(&[d1val(id),d1val(&iid),d1val(&cancel_key),d1val(&reference)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
  let claim=db.prepare("UPDATE rental_origin_cancellations SET owner=?1,lease_until=?2 WHERE booking_id=?3 AND item_id=?4
   AND state IN ('requested','pending_confirmation','manual_required','rejected') AND (owner IS NULL OR lease_until<=?5)
   AND EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?3 AND state IN ('CONFIRMED','PARTIAL') AND payment_state='paid' AND owner IS NULL) RETURNING *")
   .bind(&[d1val(&owner),d1num(at+120000),d1val(id),d1val(&iid),d1num(at)]).map_err(origin_err)?.first::<OriginCancellation>(None).await.map_err(origin_err)?;
  let Some(j)=claim else{continue;};
  let c=match Client::new(env,o.partner,host){Ok(c)=>c.with_trace(origin_line_correlation(i)),Err(_)=>{save_origin_cancel(db,id,&iid,&owner,"pending_confirmation",Some("PROVIDER_UNAVAILABLE"),None,false).await?;continue;}};
  let cap=c.request(Method::Get,"/capabilities",&[],None,None).await;
  let Ok(cap)=cap else{save_origin_cancel(db,id,&iid,&owner,"pending_confirmation",Some("PROVIDER_UNAVAILABLE"),None,false).await?;continue;};
  if ready(o.partner,&cap).is_err(){save_origin_cancel(db,id,&iid,&owner,"pending_confirmation",Some("PROVIDER_UNAVAILABLE"),None,false).await?;continue;}
  if cap["cancelSupported"]!=true&&j.armed==0{save_origin_cancel(db,id,&iid,&owner,"manual_required",Some("CANCEL_NOT_SUPPORTED"),None,false).await?;continue;}
  let before=c.status(h,&origin_ref(i),&o).await;
  let Ok(before)=before else{save_origin_cancel(db,id,&iid,&owner,"pending_confirmation",Some("OUTCOME_UNKNOWN"),None,false).await?;continue;};
  if j.armed==0&&!origin_paid(&before,&r,&o){save_origin_cancel(db,id,&iid,&owner,"manual_required",Some("PAYMENT_PROOF_REQUIRED"),None,false).await?;continue;}
  save_origin_cancel(db,id,&iid,&owner,"pending_confirmation",None,None,true).await?;
  let response=c.request(Method::Post,&format!("/holds/{h}/cancel"),&[],Some(&j.cancel_key),Some(json!({"reason":"customer_request","refund":{"method":"simulated","reference":j.reference}}))).await;
  let observed=c.status(h,&origin_ref(i),&o).await;
  let proof=response.as_ref().ok().and_then(|d|cancellation_proof(d,o.total_price));
  let verified=observed.as_ref().ok().filter(|d|d["payment"]["method"]=="simulated"&&d["payment"]["reference"]==r.reference&&d["payment"]["amount"].as_u64()==Some(o.total_price)).and_then(|d|cancellation_proof(d,o.total_price));
  if proof.is_some()&&proof==verified{save_origin_cancel(db,id,&iid,&owner,"done",None,proof,false).await?;}
  else{save_origin_cancel(db,id,&iid,&owner,"pending_confirmation",Some("OUTCOME_UNKNOWN"),None,false).await?;}
 }
 origin_view(db,id).await
}
#[cfg(test)]
#[test]
fn origin_cancel_proof_rejects_fabricated_or_legacy_refund(){
 assert_eq!(cancellation_proof(&json!({"reservationState":"cancelled","paymentState":"partially_refunded","refundAmount":50}),100),Some((50,"partially_refunded")));
 assert_eq!(cancellation_proof(&json!({"reservationState":"cancelled","paymentState":"not_applicable","refundAmount":0}),100),None);
 assert_eq!(cancellation_proof(&json!({"reservationState":"cancelled","paymentState":"refunded","refundAmount":101}),100),None);
 assert_eq!(cancellation_proof(&json!({"reservationState":"reserved","paymentState":"refunded","refundAmount":100}),100),None);
 assert_eq!(cancellation_proof(&json!({"reservationState":"cancelled","paymentState":"refunded","refundAmount":50}),100),None);
 assert_eq!(cancellation_proof(&json!({"reservationState":"cancelled","paymentState":"refunded","refundAmount":9_007_199_254_740_992_u64}),9_007_199_254_740_992_u64),None);
 assert_eq!(cancellation_proof(&json!({"reservationState":"cancelled","paymentState":"refunded","refundAmount":9_007_199_254_740_991_u64}),9_007_199_254_740_991_u64),Some((9_007_199_254_740_991_i64,"refunded")));
}


#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginCancelAllInput{consent:bool,cancel_all:bool}
#[derive(Deserialize)]
struct OriginPrimaryCancellation{state:String,reference:String,refund_percent:i64,refund_amount:Option<i64>,payment_state:Option<String>,error_code:Option<String>}
async fn origin_primary_cancellation(db:&D1Database,id:&str)->Outcome<Option<OriginPrimaryCancellation>>{
 db.prepare("SELECT * FROM rental_origin_primary_cancellations WHERE booking_id=?1").bind(&[d1val(id)]).map_err(origin_err)?.first::<OriginPrimaryCancellation>(None).await.map_err(origin_err)
}
async fn primary_cancel_eligible(db:&D1Database,id:&str)->Outcome<bool>{
 let r=db.prepare("SELECT b.booking_id FROM rental_bookings b JOIN rental_origin_orders o ON o.booking_id=b.booking_id
 JOIN rental_booking_options p ON p.booking_id=b.booking_id WHERE b.booking_id=?1
 AND b.status IN ('recorded','contacted','confirmed') AND b.start_date>date('now','+7 hours')
 AND b.total_price=o.rental_total AND o.payment_state='paid' AND o.state IN ('CONFIRMED','PARTIAL') AND o.owner IS NULL
 AND p.payment_status='paid' AND p.paid_at IS NOT NULL AND p.paid_by='origin:'||o.reference")
 .bind(&[d1val(id)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?;
 Ok(r.is_some())
}
// Unpaid abandonment is independent of paid refund policy. Both writes are a single D1 batch.
// Terminal journal states are produced only after authoritative release proof; ambiguous states stay blocked.
const UNPAID_CANCEL_ELIGIBLE_SQL:&str=r#"SELECT o.booking_id FROM rental_origin_orders o WHERE o.booking_id=?1 AND o.state='REVIEW_REQUIRED' AND o.payment_state='unpaid' AND o.owner IS NULL
 AND EXISTS(SELECT 1 FROM rental_origin_items i WHERE i.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_items i WHERE i.booking_id=o.booking_id AND (i.state NOT IN ('HOLD_FAILED','RELEASED') OR i.voucher_code IS NOT NULL OR (i.state='HOLD_FAILED' AND i.hold_id IS NOT NULL) OR (i.state='RELEASED' AND i.hold_id IS NULL)))
 AND NOT EXISTS(SELECT 1 FROM rental_addon_orders a WHERE a.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_refunds f WHERE f.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_cancellations c WHERE c.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_primary_cancellations c WHERE c.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_recovery a WHERE a.booking_id=o.booking_id)
 AND EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options p ON p.booking_id=b.booking_id WHERE b.booking_id=o.booking_id AND b.access_token=?2 AND b.status IN ('recorded','contacted','confirmed') AND b.total_price=o.rental_total AND p.payment_status='unpaid' AND p.paid_at IS NULL AND p.paid_by IS NULL)"#;
const UNPAID_CANCEL_ORDER_SQL:&str=r#"UPDATE rental_origin_orders AS o SET state='CANCELLED',updated_ms=?3 WHERE o.booking_id=?1 AND o.state='REVIEW_REQUIRED' AND o.payment_state='unpaid' AND o.owner IS NULL
 AND EXISTS(SELECT 1 FROM rental_origin_items i WHERE i.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_items i WHERE i.booking_id=o.booking_id AND (i.state NOT IN ('HOLD_FAILED','RELEASED') OR i.voucher_code IS NOT NULL OR (i.state='HOLD_FAILED' AND i.hold_id IS NOT NULL) OR (i.state='RELEASED' AND i.hold_id IS NULL)))
 AND NOT EXISTS(SELECT 1 FROM rental_addon_orders a WHERE a.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_refunds f WHERE f.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_cancellations c WHERE c.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_primary_cancellations c WHERE c.booking_id=o.booking_id)
 AND NOT EXISTS(SELECT 1 FROM rental_origin_recovery a WHERE a.booking_id=o.booking_id)
 AND EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options p ON p.booking_id=b.booking_id WHERE b.booking_id=o.booking_id AND b.access_token=?2 AND b.status IN ('recorded','contacted','confirmed') AND b.total_price=o.rental_total AND p.payment_status='unpaid' AND p.paid_at IS NULL AND p.paid_by IS NULL)"#;
const UNPAID_CANCEL_BOOKING_SQL:&str=r#"UPDATE rental_bookings SET status='cancelled' WHERE booking_id=?1 AND access_token=?2 AND status IN ('recorded','contacted','confirmed') AND EXISTS(SELECT 1 FROM rental_origin_orders o JOIN rental_booking_options p ON p.booking_id=o.booking_id WHERE o.booking_id=?1 AND o.state='CANCELLED' AND o.payment_state='unpaid' AND o.owner IS NULL AND p.payment_status='unpaid' AND p.paid_at IS NULL AND p.paid_by IS NULL)"#;
async fn unpaid_cancel_eligible(db:&D1Database,id:&str,token:&str)->Outcome<bool>{
 Ok(db.prepare(UNPAID_CANCEL_ELIGIBLE_SQL).bind(&[d1val(id),d1val(token)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?.is_some())
}
async fn origin_cancel_unpaid(db:&D1Database,id:&str,token:&str)->Outcome<Value>{
 // Do not preflight then write separately: predicates are repeated inside the atomic batch.
 db.batch(vec![
  db.prepare(UNPAID_CANCEL_ORDER_SQL).bind(&[d1val(id),d1val(token),d1num(origin_now())]).map_err(origin_err)?,
  db.prepare(UNPAID_CANCEL_BOOKING_SQL).bind(&[d1val(id),d1val(token)]).map_err(origin_err)?
 ]).await.map_err(origin_err)?;
 let done=db.prepare("SELECT o.booking_id FROM rental_origin_orders o JOIN rental_bookings b ON b.booking_id=o.booking_id JOIN rental_booking_options p ON p.booking_id=b.booking_id WHERE o.booking_id=?1 AND b.access_token=?2 AND o.state='CANCELLED' AND o.payment_state='unpaid' AND o.owner IS NULL AND b.status='cancelled' AND p.payment_status='unpaid' AND p.paid_at IS NULL AND p.paid_by IS NULL").bind(&[d1val(id),d1val(token)]).map_err(origin_err)?.first::<Value>(None).await.map_err(origin_err)?;
 if done.is_none(){return Err(Failure::Rejected(409,"UNPAID_CANCEL_NOT_READY".into()));}
 origin_view(db,id).await
}

async fn origin_cancel_all(db:&D1Database,env:&Env,host:&str,id:&str,token:&str,input:OriginCancelAllInput)->Outcome<Value>{
 if !env.var("RENTAL_ORIGIN_CANCEL_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){return Err(Failure::Disabled);}
 if !input.consent||!input.cancel_all{return Err(Failure::InvalidInput);}
 if origin_load(db,id).await.map_err(origin_err)?.is_some_and(|o|o.payment_state=="unpaid"){return origin_cancel_unpaid(db,id,token).await;}
 if origin_primary_cancellation(db,id).await?.is_some_and(|p|p.state=="done"){return origin_view(db,id).await;}
 // Use the same explicitly configured provider policy, never invent a refund rate.
 let pct=super::interop_refund_percent(env).ok_or(Failure::NotReady)?;
 let r=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::NotReady)?;
 let items=origin_items(db,id).await.map_err(origin_err)?;
 if !origin_cancellation_eligible(db,id).await?||!primary_cancel_eligible(db,id).await?{
  return Err(Failure::Rejected(409,"PRIMARY_CANCEL_NOT_ALLOWED".into()));
 }
 let reference=format!("REF-PRIMARY-{id}");
 db.prepare("INSERT INTO rental_origin_primary_cancellations(booking_id,reference,state,refund_percent) VALUES(?1,?2,'requested',?3)
 ON CONFLICT(booking_id) DO NOTHING").bind(&[d1val(id),d1val(&reference),d1num(pct)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
 let journal=origin_primary_cancellation(db,id).await?.ok_or(Failure::Unknown)?;
 if journal.state=="done"{return origin_view(db,id).await;}
 if journal.refund_percent!=pct{return Err(Failure::Rejected(409,"PRIMARY_POLICY_CHANGED".into()));}
 let confirmed:Vec<_>=items.iter().filter(|i|i.state=="CONFIRMED").map(|i|i.item_id.clone()).collect();
 if !confirmed.is_empty(){origin_cancel(db,env,host,id,OriginRefundInput{consent:true,item_ids:confirmed.clone()}).await?;}
 let evidence=origin_cancellations(db,id).await?;
 if confirmed.iter().any(|i|!evidence.iter().any(|c|c.item_id==*i&&c.state=="done")){return origin_view(db,id).await;}
 if !primary_cancel_eligible(db,id).await?{
  if origin_primary_cancellation(db,id).await?.is_some_and(|p|p.state=="done"){return origin_view(db,id).await;}
  db.prepare("UPDATE rental_origin_primary_cancellations SET state='manual_required',error_code='PRIMARY_POLICY_CHANGED' WHERE booking_id=?1 AND state<>'done'").bind(&[d1val(id)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
  return origin_view(db,id).await;
 }
 let amount=r.rental_total*pct/100;
 let state=if amount==r.rental_total{"refunded"}else if amount>0{"partially_refunded"}else{"paid"};
 db.prepare("UPDATE rental_origin_primary_cancellations SET state='done',refund_amount=?1,payment_state=?2,error_code=NULL WHERE booking_id=?3 AND state='requested'")
 .bind(&[d1num(amount),d1val(state),d1val(id)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
 origin_view(db,id).await
}

fn canonical_order_status(state:&str,items:&[Value])->&'static str{
 if state=="CANCELLED"{return "cancelled";}
 if state=="CANCEL_PENDING"||(state!="PREPARING"&&items.iter().any(|i|matches!(i["state"].as_str(),Some("HOLD_UNKNOWN"|"HOLD_IN_FLIGHT"|"CONFIRM_UNKNOWN"|"CONFIRM_PENDING"|"RELEASE_UNKNOWN"|"RELEASE_PENDING"|"HELD")))){return "pending_confirmation";}
 match state{"PARTIAL"|"PARTIALLY_FULFILLED"=>"partially_fulfilled","CONFIRMED"=>"paid","NONE"|"REVIEW_REQUIRED"=>"draft","PREPARING"=>"awaiting_payment",_=>"pending_confirmation"}
}
fn canonical_line(line:&Value,c:Option<&OriginCancellation>)->Value{
 let requested=c.is_some_and(|c|!matches!(c.state.as_str(),"done"|"rejected"));
 let unresolved=requested&&c.is_some_and(|c|c.armed!=0);
 let reservation=if unresolved{None}else{match line["state"].as_str(){Some("CONFIRMED")=>Some("reserved"),Some("CANCELLED")=>Some("cancelled"),Some("HELD")=>Some("awaiting_payment"),_=>None}};
 let pay=line["paymentState"].as_str().filter(|p|matches!(*p,"unpaid"|"paid"|"failed"|"refunded"|"partially_refunded"|"not_applicable"));
 let settlement=line["settlementState"].as_str().or(if !unresolved&&line["state"]=="CONFIRMED"{Some("allocated")}else{None});
 json!({"reservationState":reservation,"paymentState":pay,"settlementState":settlement,
 "cancellationState":if c.is_some_and(|c|c.state=="done"){"done"}else if c.is_some_and(|c|c.state=="rejected"){"rejected"}else if requested{"requested"}else{"none"},
 "refundState":if line["refund"]["amount"].as_i64().is_some_and(|n|n>0){"done"}else if unresolved{"pending"}else{"none"}})
}


#[derive(Deserialize)]
struct OriginRecoveryJob { booking_id:String, deadline_ms:i64 }
// PM: do not dispatch another hold, confirm or charge from automatic recovery.
pub(crate) async fn scheduled_origin_recovery(env:&Env)->Outcome<()>{
 if !env.var("RENTAL_ORIGIN_RECOVERY_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){return Ok(());}
 let host=match env.var("BOOKING_EVENT_SCOPE").ok().map(|v|v.to_string()).as_deref(){
  Some("staging")=>"jogjatrans-interop-02.jogjawisata.workers.dev",
  Some("production")=>"jogjatrans-service.jogjawisata.workers.dev",_=>return Ok(())};
 let db=env.d1("DB").map_err(origin_err)?;
 let at=origin_now();
 db.prepare("UPDATE rental_origin_recovery SET state='done',lease_id=NULL WHERE state='pending' AND lease_until_ms<=?1 AND EXISTS(SELECT 1 FROM rental_origin_orders o WHERE o.booking_id=rental_origin_recovery.booking_id AND o.state='CONFIRMED' AND o.owner IS NULL)").bind(&[d1num(at)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
 db.prepare("UPDATE rental_origin_recovery SET state='manual_required',lease_id=NULL WHERE state='pending' AND deadline_ms<=?1 AND lease_until_ms<=?1").bind(&[d1num(at)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
 let jobs=db.prepare("SELECT booking_id,deadline_ms FROM rental_origin_recovery WHERE state='pending' AND next_attempt_ms<=?1 AND deadline_ms>?1 AND lease_until_ms<=?1 ORDER BY next_attempt_ms LIMIT 3").bind(&[d1num(at)]).map_err(origin_err)?.all().await.map_err(origin_err)?.results::<OriginRecoveryJob>().map_err(origin_err)?;
 for job in jobs{
  let id=&job.booking_id;let now=origin_now();let lease=super::Uuid::new_v4().to_string();
  let claim=db.prepare("UPDATE rental_origin_recovery SET lease_id=?1,lease_until_ms=?2,attempts=attempts+1 WHERE booking_id=?3 AND state='pending' AND next_attempt_ms<=?4 AND deadline_ms>?4 AND lease_until_ms<=?4 RETURNING booking_id,deadline_ms").bind(&[d1val(&lease),d1num(now+120000),d1val(id),d1num(now)]).map_err(origin_err)?.first::<OriginRecoveryJob>(None).await.map_err(origin_err)?;
  let Some(claim)=claim else{continue;};
  let attempt:Outcome<bool>=async{
   let mut view=origin_reconcile(&db,env,host,id).await?;
   let ids:Vec<String>=view["addons"].as_array().into_iter().flatten().filter(|v|v["refundEligible"]==true).filter_map(|v|v["itemId"].as_str().map(str::to_owned)).collect();
   for item_id in ids{
    if origin_now()>=claim.deadline_ms{break;}
    if let Ok(updated)=origin_refund(&db,env,host,id,OriginRefundInput{consent:true,item_ids:vec![item_id]}).await{view=updated;}
   }
   Ok(view["order"].is_object()&&view["order"]["processing"]==false&&view["addons"].as_array().is_some_and(|items|items.iter().all(|i|i["state"]=="CONFIRMED"||(i["state"]=="CONFIRM_FAILED"&&i["refund"].is_object()))))
  }.await;
  let state=if attempt.unwrap_or(false){"done"}else if origin_now()>=claim.deadline_ms{"manual_required"}else{"pending"};
  db.prepare("UPDATE rental_origin_recovery SET state=?1,next_attempt_ms=?2,lease_id=NULL,lease_until_ms=0 WHERE booking_id=?3 AND lease_id=?4").bind(&[d1val(state),d1num((now/120000+1)*120000),d1val(id),d1val(&lease)]).map_err(origin_err)?.run().await.map_err(origin_err)?;
 }
 Ok(())
}

#[cfg(test)]
#[test]
fn origin_correlation_and_operation_keys_preserve_legacy(){
 let id=origin_correlation("RT-QA012345").unwrap();
 assert_eq!(id,"TRN-RT-QA012345");
 assert!(origin_correlation("bad_id").is_err());
 assert!(origin_correlation(&"a".repeat(53)).is_err());
 let mut item=OriginItem{item_id:format!("{id}-L2"),offer_json:"{}".into(),state:"CONFIRMED".into(),hold_id:None,expires_ms:None,voucher_code:None,error_code:None};
 assert_eq!(origin_ref(&item),"TRN-RT-QA012345-L2");
 for (action,suffix) in [("hold","HOLD"),("confirm","CONF"),("release","REL"),("cancel","CANC")]{assert_eq!(origin_key(&item,action),format!("{id}-L2-{suffix}"));}
 item.item_id="a".repeat(64);
 assert_eq!(origin_ref(&item),format!("JTB-{}","a".repeat(40)));
 assert_eq!(origin_key(&item,"confirm"),format!("confirm-{}","a".repeat(40)));
}
