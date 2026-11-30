// Included in addon_interop: reuse the scoped provider client and validated cached offers.
use worker::D1Database;
use super::{d1val,d1num};
fn origin_now()->i64{js_sys::Date::now() as i64}
pub(crate) fn origin_enabled(env:&Env)->bool{env.var("RENTAL_ORIGIN_CHECKOUT_ENABLED").ok().is_some_and(|v|v.to_string()=="true")}
#[derive(Deserialize)] struct OriginOrder{booking_id:String,fingerprint:String,reference:String,method:String,rental_total:i64,total:i64,state:String,payment_state:String,owner:Option<String>,updated_ms:i64}
#[derive(Deserialize)] struct OriginItem{item_id:String,offer_json:String,state:String,hold_id:Option<String>,expires_ms:Option<i64>,voucher_code:Option<String>,error_code:Option<String>}
#[derive(Deserialize,Serialize)] #[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginPick{provider:Partner,offer_key:String,expected_total_price:u64}
#[derive(Deserialize)] #[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginInput{consent:bool,method:String,email:Option<String>,addons:Vec<OriginPick>}
#[derive(Deserialize)] struct OriginRefund{item_id:String,amount:i64,reference:String}
#[derive(Deserialize)] #[serde(rename_all="camelCase",deny_unknown_fields)]
struct OriginRefundInput{consent:bool,item_ids:Vec<String>}
async fn origin_refunds(db:&D1Database,id:&str)->Outcome<Vec<OriginRefund>>{
 db.prepare("SELECT item_id,amount,reference FROM rental_origin_refunds WHERE booking_id=?1").bind(&[d1val(id)]).map_err(origin_err)?.all().await.map_err(origin_err)?.results::<OriginRefund>().map_err(origin_err)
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
fn origin_ref(i:&OriginItem)->String{format!("JTB-{}",&i.item_id[..40])}
fn origin_key(i:&OriginItem,action:&str)->String{format!("{action}-{}",&i.item_id[..40])}
fn origin_paid(d:&Value,r:&OriginOrder,o:&Offer)->bool{
 d["reservationState"]=="reserved"&&d["paymentState"]=="paid"&&d["payment"]["method"]=="simulated"&&d["payment"]["reference"]==r.reference&&d["payment"]["amount"].as_u64()==Some(o.total_price)&&d["voucher"]["code"].as_str().is_some_and(|s|valid_id(s,100))
}
pub(crate) async fn origin_public(db:&D1Database,id:&str)->worker::Result<Value>{
 origin_view(db,id).await.map_err(|_|worker::Error::RustError("Origin basket unavailable".into()))
}
async fn origin_view(db:&D1Database,id:&str)->Outcome<Value>{
 let Some(r)=origin_load(db,id).await.map_err(origin_err)? else{return Ok(json!({"status":"NONE","order":null,"addons":[]}));};
 let mut allocated=if r.payment_state=="paid"{r.rental_total}else{0};
 let refunds=origin_refunds(db,id).await?;
 let refunded_total:i64=refunds.iter().map(|v|v.amount).sum();
 let mut items=Vec::new();
 for i in origin_items(db,id).await.map_err(origin_err)?{
  let o=origin_offer(&i)?;
  if i.state=="CONFIRMED"{allocated+=o.total_price as i64;}
  let refund=refunds.iter().find(|v|v.item_id==i.item_id);
  items.push(json!({"itemId":i.item_id,"provider":o.partner.name(),"name":o.name,"state":i.state,"totalPrice":o.total_price,"voucherCode":i.voucher_code,"errorCode":i.error_code,"paymentState":if refund.is_some(){"refunded"}else if i.state=="CONFIRMED"{"paid"}else if i.state=="CONFIRM_FAILED"{"unpaid"}else if r.payment_state=="paid"{"unknown"}else{"unpaid"},"refund":refund.map(|v|json!({"amount":v.amount,"reference":v.reference})),"refundEligible":refund.is_none()&&r.payment_state=="paid"&&r.owner.is_none()&&matches!(r.state.as_str(),"PARTIAL"|"UNKNOWN")&&i.state=="CONFIRM_FAILED"&&i.hold_id.is_some()}));
 }
 Ok(json!({"status":r.state,"order":{"id":r.booking_id,"simulation":true,"rentalTotal":r.rental_total,"totalPrice":r.total,"method":r.method,"paymentState":r.payment_state,"paymentReference":if r.payment_state=="paid"{Some(r.reference)}else{None},"allocatedTotal":allocated,"pendingAllocation":if r.payment_state=="paid"{r.total-allocated-refunded_total}else{0},"refundedTotal":refunded_total,"netPaid":if r.payment_state=="paid"{r.total-refunded_total}else{0},"processing":r.owner.is_some(),"recoveryAvailable":r.owner.is_none()||origin_now()-r.updated_ms>300000},"addons":items}))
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
  let d=match Client::new(env,o.partner,host){Ok(c)=>{let _=c.release(h,&origin_ref(i),&o,&origin_key(i,"release")).await;c.status(h,&origin_ref(i),&o).await},Err(e)=>Err(e)};
  let ok=d.as_ref().is_ok_and(|v|matches!(v["reservationState"].as_str(),Some("cancelled"|"expired"))&&v["paymentState"]=="unpaid");
  origin_change(db,id,owner,i,if ok{"RELEASED"}else{"RELEASE_UNKNOWN"},None,None,None,None).await?;
 }
 for i in origin_items(db,id).await.map_err(origin_err)?{if i.state=="NOT_STARTED"{origin_change(db,id,owner,&i,"HOLD_FAILED",None,None,None,Some("NOT_DISPATCHED")).await?;}}
 let uncertain=origin_items(db,id).await.map_err(origin_err)?.iter().any(|i|matches!(i.state.as_str(),"HOLD_IN_FLIGHT"|"HOLD_UNKNOWN"|"HELD"|"RELEASE_PENDING"|"RELEASE_UNKNOWN"));
 origin_finish(db,id,owner,if uncertain{"UNKNOWN_BEFORE_PAYMENT"}else{"REVIEW_REQUIRED"}).await
}
async fn origin_checkout(db:&D1Database,env:&Env,host:&str,b:&super::RentalBookingRow,token:&str,mut input:OriginInput)->Outcome<Value>{
 let id=&b.booking_id;
 if !input.consent||!super::rental_payment_method_valid(&input.method)||input.addons.is_empty()||input.addons.len()>6{return Err(Failure::InvalidInput);}
 input.addons.sort_by_key(|p|format!("{}:{}",p.provider.name(),p.offer_key));
 if input.addons.windows(2).any(|w|w[0].provider==w[1].provider&&w[0].offer_key==w[1].offer_key){return Err(Failure::InvalidInput);}
 let fingerprint=digest(&format!("{}:{}:{}",input.method,serde_json::to_string(&input.addons).map_err(|_|Failure::InvalidInput)?,input.email.as_deref().unwrap_or("")));
 if let Some(r)=origin_load(db,id).await.map_err(origin_err)?{if r.fingerprint!=fingerprint{return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}return origin_view(db,id).await;}
 // New baskets only: existing orders must still be recoverable and replayable.
 if [Partner::Hotel,Partner::Wisata].iter().any(|p|input.addons.iter().filter(|x|x.provider==*p).count()>3){return Err(Failure::InvalidInput);}
 if !origin_enabled(env)||!matches!(b.status.as_str(),"recorded"|"contacted"|"confirmed"){return Err(Failure::NotReady);}
 let journal=Journal::new(db);let mut offers=Vec::new();let mut total=b.total_price;
 for p in &input.addons{
  if journal.find(id,token,p.provider).await?.is_some(){return Err(Failure::Rejected(409,"LEGACY_ADDON_EXISTS".into()));}
  let o=journal.selected(id,token,p.provider,&p.offer_key).await?;
  if o.total_price!=p.expected_total_price||o.total_price>1_000_000_000||o.selection.start<b.start_date||o.selection.end>b.end_date{return Err(Failure::InvalidInput);}
  let c=Client::new(env,p.provider,host)?;let cap=c.request(Method::Get,"/capabilities",&[],None,None).await?;ready(p.provider,&cap)?;
  if cap["paymentSupported"]!=true||cap["paymentMode"]!="simulated"{return Err(Failure::NotReady);}
  hold_body(&o,"JTB-validation-0123456789",&b.customer_name,Some(&b.customer_phone),input.email.as_deref(),true)?;
  total+=o.total_price as i64;offers.push(o);
 }
 let owner=super::Uuid::new_v4().to_string();let reference=format!("PAY-{}",&digest(&format!("trans-origin:{id}"))[..48]);
 let mut stmts=vec![db.prepare("INSERT INTO rental_origin_orders(booking_id,fingerprint,reference,method,rental_total,total,state,owner,updated_ms) SELECT b.booking_id,?2,?3,?4,b.total_price,?5,'PREPARING',?6,?7 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id WHERE b.booking_id=?1 AND b.access_token=?8 AND b.status IN ('recorded','contacted','confirmed') AND o.payment_status='unpaid' AND o.payment_method=?4 AND NOT EXISTS(SELECT 1 FROM interop_holds WHERE booking_id=b.booking_id) AND NOT EXISTS(SELECT 1 FROM rental_addon_orders WHERE booking_id=b.booking_id) ON CONFLICT DO NOTHING").bind(&[d1val(id),d1val(&fingerprint),d1val(&reference),d1val(&input.method),d1num(total),d1val(&owner),d1num(origin_now()),d1val(token)]).map_err(origin_err)?];
 for (idx,o) in offers.iter().enumerate(){
  let item=format!("{:02}{}",idx,&digest(&format!("{}:{}:{}",id,o.partner.name(),o.id))[..62]);
  stmts.push(db.prepare("INSERT INTO rental_origin_items(booking_id,item_id,offer_json,state) SELECT ?1,?2,?3,'NOT_STARTED' WHERE EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1 AND owner=?4)").bind(&[d1val(id),d1val(&item),d1val(&serde_json::to_string(o).map_err(|_|Failure::Unknown)?),d1val(&owner)]).map_err(origin_err)?);
 }
 db.batch(stmts).await.map_err(origin_err)?;
 let r=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::Rejected(409,"BASKET_CONFLICT".into()))?;
 if r.fingerprint!=fingerprint{return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}
 if r.owner.as_deref()!=Some(owner.as_str()){return origin_view(db,id).await;}
 for i in origin_items(db,id).await.map_err(origin_err)?{
  let o=origin_offer(&i)?;let c=Client::new(env,o.partner,host)?;
  origin_change(db,id,&owner,&i,"HOLD_IN_FLIGHT",None,None,None,None).await?;
  match c.hold(&o,&origin_ref(&i),&origin_key(&i,"hold"),&b.customer_name,Some(&b.customer_phone),input.email.as_deref(),true).await{
   Ok(d) if d["reservationState"]=="awaiting_payment"=>{
    let h=field(&d,"holdId")?;let expiry=js_sys::Date::parse(field(&d,"expiresAt")?) as i64;
    origin_change(db,id,&owner,&i,"HELD",Some(h),Some(expiry),None,None).await?;
    if d["paymentState"]!="unpaid"||expiry<=origin_now()+30000{return origin_abort(db,env,host,id,&owner).await;}
   },
   Err(Failure::Rejected(status,code)) if definitely_no_hold(status,&code)=>{
    origin_change(db,id,&owner,&i,"HOLD_FAILED",None,None,None,Some(&code)).await?;
    return origin_abort(db,env,host,id,&owner).await;
   },
   _=>{origin_change(db,id,&owner,&i,"HOLD_UNKNOWN",None,None,None,Some("OUTCOME_UNKNOWN")).await?;return origin_abort(db,env,host,id,&owner).await;}
  }
 }
 let paid=db.prepare("UPDATE rental_origin_orders SET payment_state='paid',state='PAID_CONFIRMING',updated_ms=?1 WHERE booking_id=?2 AND owner=?3 AND payment_state='unpaid' RETURNING *").bind(&[d1num(origin_now()),d1val(id),d1val(&owner)]).map_err(origin_err)?.first::<OriginOrder>(None).await;
 let r=match paid{Ok(Some(r))=>r,Ok(None)=>return Err(Failure::Unknown),Err(_)=>{let current=origin_load(db,id).await.map_err(origin_err)?.ok_or(Failure::Unknown)?;if current.owner.as_deref()==Some(owner.as_str())&&current.payment_state=="unpaid"{return origin_abort(db,env,host,id,&owner).await;}return Err(Failure::Unknown);}};
 for i in origin_items(db,id).await.map_err(origin_err)?{
  let o=origin_offer(&i)?;let h=i.hold_id.as_deref().ok_or(Failure::Unknown)?;let c=Client::new(env,o.partner,host)?;
  origin_change(db,id,&owner,&i,"CONFIRM_PENDING",None,None,None,None).await?;
  let path=format!("/holds/{h}/confirm");let body=json!({"payment":{"method":"simulated","reference":r.reference,"amount":o.total_price}});
  let mut d=c.request(Method::Post,&path,&[],Some(&origin_key(&i,"confirm")),Some(body)).await.and_then(|v|snapshot(o.partner,v,Some(h),&origin_ref(&i),&o));
  if !d.as_ref().is_ok_and(|v|origin_paid(v,&r,&o)){d=c.status(h,&origin_ref(&i),&o).await;}
  if let Ok(v)=&d{if origin_paid(v,&r,&o){origin_change(db,id,&owner,&i,"CONFIRMED",None,None,v["voucher"]["code"].as_str(),None).await?;continue;}}
  let failed=d.as_ref().is_ok_and(|v|matches!(v["reservationState"].as_str(),Some("cancelled"|"expired"))&&v["paymentState"]=="unpaid");
  origin_change(db,id,&owner,&i,if failed{"CONFIRM_FAILED"}else{"CONFIRM_UNKNOWN"},None,None,None,Some("OUTCOME_UNKNOWN")).await?;
  return origin_finish(db,id,&owner,if failed{"PARTIAL"}else{"UNKNOWN"}).await;
 }
 origin_finish(db,id,&owner,"CONFIRMED").await
}
async fn origin_reconcile(db:&D1Database,env:&Env,host:&str,id:&str)->Outcome<Value>{
 let Some(r)=origin_load(db,id).await.map_err(origin_err)? else{return origin_view(db,id).await;};
 if matches!(r.state.as_str(),"CONFIRMED"|"REVIEW_REQUIRED")||r.owner.is_some()&&origin_now()-r.updated_ms<=300000{return origin_view(db,id).await;}
 let owner=super::Uuid::new_v4().to_string();
 let claimed=db.prepare("UPDATE rental_origin_orders SET owner=?1,state='RECOVERING',updated_ms=?2 WHERE booking_id=?3 AND owner IS ?4 AND updated_ms=?5 RETURNING *").bind(&[d1val(&owner),d1num(origin_now()),d1val(id),r.owner.as_deref().map(d1val).unwrap_or(JsValue::NULL),d1num(r.updated_ms)]).map_err(origin_err)?.first::<OriginOrder>(None).await.map_err(origin_err)?;
 if claimed.is_none(){return origin_view(db,id).await;}
 let refunded=origin_refunds(db,id).await?;
 for i in origin_items(db,id).await.map_err(origin_err)?{
  if refunded.iter().any(|v|v.item_id==i.item_id)||matches!(i.state.as_str(),"CONFIRMED"|"HOLD_FAILED"|"RELEASED"){continue;}
  let o=origin_offer(&i)?;
  let d=if let Some(h)=i.hold_id.as_deref(){match Client::new(env,o.partner,host){Ok(c)=>c.status(h,&origin_ref(&i),&o).await,Err(e)=>Err(e)}}else{Err(Failure::Unknown)};
  if let Ok(v)=&d{
   if r.payment_state=="paid"&&origin_paid(v,&r,&o){origin_change(db,id,&owner,&i,"CONFIRMED",None,None,v["voucher"]["code"].as_str(),None).await?;continue;}
   if matches!(v["reservationState"].as_str(),Some("cancelled"|"expired"))&&v["paymentState"]=="unpaid"{origin_change(db,id,&owner,&i,if r.payment_state=="paid"{"CONFIRM_FAILED"}else{"RELEASED"},None,None,None,None).await?;continue;}
  }
  origin_change(db,id,&owner,&i,if r.payment_state=="paid"{"CONFIRM_UNKNOWN"}else if i.state=="NOT_STARTED"{"HOLD_FAILED"}else{"HOLD_UNKNOWN"},None,None,None,None).await?;
 }
 let items=origin_items(db,id).await.map_err(origin_err)?;
 let state=if r.payment_state=="paid"{if items.iter().all(|i|i.state=="CONFIRMED"){"CONFIRMED"}else if items.iter().any(|i|i.state=="CONFIRM_FAILED"){"PARTIAL"}else{"UNKNOWN"}}else if items.iter().all(|i|matches!(i.state.as_str(),"HOLD_FAILED"|"RELEASED")){"REVIEW_REQUIRED"}else{"UNKNOWN_BEFORE_PAYMENT"};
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
   let d=Client::new(env,o.partner,host)?.status(h,&origin_ref(i),&o).await?;
   if !matches!(d["reservationState"].as_str(),Some("cancelled"|"expired"))||d["paymentState"]!="unpaid"{return Err(denied());}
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
 match result{Ok(v)=>worker::Response::from_json(&v),Err(e)=>reply_error(e)}
}
