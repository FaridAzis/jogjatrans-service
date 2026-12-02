// Official contract: interop-contract.yaml. Historical patch notes: docs/INTEROP_0.2_DRAFT.md.
// No payment collection; staff fulfillment remains separate.
const HOLD_MS:i64=15*60*1000;
fn interop_now()->i64{js_sys::Date::now() as i64}
fn interop_iso(ms:i64)->String{js_sys::Date::new(&JsValue::from_f64(ms as f64)).to_iso_string().as_string().unwrap_or_default()}
fn interop_equal(a:&str,b:&str)->bool{
    use sha2::{Digest,Sha256};
    let a=Sha256::digest(a.as_bytes()); let b=Sha256::digest(b.as_bytes());
    a.iter().zip(b.iter()).fold(0u8,|v,(x,y)|v|(x^y))==0
}
// Reserved token namespace: isolated, expiring hash-only GET authentication.
fn trip_readonly_valid(token:&str,digest:&str,expires:&str,now:i64,scope:&str,host:&str,method:&str,path:&str)->bool{
    use sha2::{Digest,Sha256};
    if scope!="staging"||host!="jogjatrans-interop-02.jogjawisata.workers.dev"||method!="GET"||!matches!(path,"/api/v1/interop/capabilities"|"/api/v1/interop/offers"){return false;}
    let Some(raw)=token.strip_prefix("jtr_ro_") else{return false;};
    if raw.len()!=48||!raw.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_')||digest.len()!=64||!digest.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))||expires.len()!=10||!expires.bytes().all(|b|b.is_ascii_digit()){return false;}
    let Ok(exp)=expires.parse::<i64>() else{return false;};
    if !(1..=86400).contains(&(exp-now)){return false;}
    interop_equal(&format!("{:x}",Sha256::digest(token.as_bytes())),digest)
}
#[test]
fn trip_readonly_scope(){
    use sha2::{Digest,Sha256};
    let token=format!("jtr_ro_{}","a".repeat(48));let digest=format!("{:x}",Sha256::digest(token.as_bytes()));let host="jogjatrans-interop-02.jogjawisata.workers.dev";let now=1796184000;
    let allowed=|scope,host,method,path,at|trip_readonly_valid(&token,&digest,"1796187600",at,scope,host,method,path);
    assert!(allowed("staging",host,"GET","/api/v1/interop/capabilities",now));
    assert!(allowed("staging",host,"GET","/api/v1/interop/offers",now));
    for path in ["/api/v1/interop/holds","/api/v1/interop/booking-events","/api/v1/interop/offers/"]{assert!(!allowed("staging",host,"GET",path,now));}
    assert!(!allowed("staging",host,"POST","/api/v1/interop/offers",now));
    assert!(!allowed("production",host,"GET","/api/v1/interop/offers",now));
    assert!(!allowed("staging","jogjatrans-service.jogjawisata.workers.dev","GET","/api/v1/interop/offers",now));
    assert!(!allowed("staging",host,"GET","/api/v1/interop/offers",1796187600));
    assert!(!trip_readonly_valid(&token,&"0".repeat(64),"1796187600",now,"staging",host,"GET","/api/v1/interop/offers"));
}

fn interop_auth(req:&Request,env:&Env)->Option<String>{
    let header=req.headers().get("Authorization").ok()??;
    let token=header.strip_prefix("Bearer ")?;
    if token.starts_with("jtr_ro_"){
        let u=req.url().ok()?;
        if u.scheme()!="https"||req.method()!=Method::Get{return None;}
        let scope=env.var("BOOKING_EVENT_SCOPE").ok()?.to_string();
        let digest=env.var("TRIP_STAGING_READONLY_SHA256").ok()?.to_string();
        let expires=env.var("TRIP_STAGING_READONLY_EXPIRES_AT").ok()?.to_string();
        return trip_readonly_valid(token,&digest,&expires,interop_now()/1000,&scope,u.host_str()?,"GET",u.path()).then(||"trip-readonly".to_owned());
    }
    if token.len()<24||token.len()>256{return None;}
    if env.secret("BOOKING_EVENT_ITINERARY_READER_TOKEN").is_ok_and(|v|interop_equal(token,&v.to_string())){return None;}
    // Separate secrets, never a caller-supplied partner name.
    let mut found=None;
    for (id,key) in [("hotel","INTEROP_PARTNER_HOTEL_TOKEN"),("wisata","INTEROP_PARTNER_WISATA_TOKEN"),("itinerary","INTEROP_PARTNER_ITINERARY_TOKEN")]{
        if let Ok(secret)=env.secret(key){
            let secret=secret.to_string();
            if secret.len()>=24&&interop_equal(token,&secret){
                if found.is_some(){return None;} // reject accidentally duplicated credentials
                found=Some(id.to_string());
            }
        }
    }
    // Independent staging credential for the existing Wisata identity.
    // Never replaces a legacy token or authorizes a request on the ordinary host.
    let isolated=env.var("BOOKING_EVENT_SCOPE").ok().is_some_and(|v|v.to_string()=="staging")
        && req.url().ok().is_some_and(|u|u.scheme()=="https"&&u.host_str()==Some("jogjatrans-interop-02.jogjawisata.workers.dev"));
    if isolated {
        if let Ok(value)=env.secret("INTEROP_STAGING_WISATA_PARTNER_TOKEN") {
            let value=value.to_string();
            if (32..=256).contains(&value.len()) && value.bytes().all(|b|b.is_ascii_graphic()) && interop_equal(token,&value) {
                if found.is_some(){return None;}
                for name in ["INTEROP_OFFER_SIGNING_KEY","INTEROP_LOG_READ_TOKEN","HOTEL_INTEROP_TOKEN","WISATA_INTEROP_TOKEN","BOOKING_EVENT_HOTEL_TOKEN","BOOKING_EVENT_WISATA_TOKEN","BOOKING_EVENT_ITINERARY_TOKEN","INTEROP_CHECKER_A_TOKEN","INTEROP_CHECKER_B_TOKEN"]{
                    if env.secret(name).is_ok_and(|v|interop_equal(&value,&v.to_string())){return None;}
                }
                if env.secret("BOOKING_EVENT_FEED_KEYS").is_ok_and(|v|v.to_string().split(',').filter_map(|item|item.split_once(':')).any(|(_,key)|interop_equal(key.trim(),&value))){return None;}
                found=Some("wisata".to_owned());
            }
        }
    }
    // Two isolated checker identities are available only on the dedicated staging host.
    // They are provisioned temporarily by CI and never replace the three partner secrets.
    let qa=env.var("INTEROP_STAGING_CHECKER_ENABLED").ok().is_some_and(|v|v.to_string()=="true") &&
        req.url().ok().is_some_and(|u|u.scheme()=="https"&&u.host_str()==Some("jogjatrans-interop-02.jogjawisata.workers.dev"));
    if qa {
        for (id,key) in [("checker_a","INTEROP_CHECKER_A_TOKEN"),("checker_b","INTEROP_CHECKER_B_TOKEN")] {
            if let Ok(secret)=env.secret(key){
                let secret=secret.to_string();
                if secret.len()>=24&&interop_equal(token,&secret){
                    if found.is_some(){return None;}
                    found=Some(id.to_string());
                }
            }
        }
    }
    found
}
fn interop_signing_key(env:&Env)->Option<String>{
    let s=env.secret("INTEROP_OFFER_SIGNING_KEY").ok()?.to_string();
    if s.len()<32{return None;}
    for name in ["INTEROP_PARTNER_HOTEL_TOKEN","INTEROP_PARTNER_WISATA_TOKEN","INTEROP_PARTNER_ITINERARY_TOKEN","INTEROP_CHECKER_A_TOKEN","INTEROP_CHECKER_B_TOKEN","INTEROP_STAGING_WISATA_PARTNER_TOKEN"]{
        if env.secret(name).is_ok_and(|token| interop_equal(&s,&token.to_string())){return None;}
    }
    Some(s)
}
fn interop_signature(key:&str,message:&str)->String{
    use sha2::{Digest,Sha256};
    let mut block=[0u8;64];let bytes=key.as_bytes();
    if bytes.len()>64{block[..32].copy_from_slice(&Sha256::digest(bytes));}else{block[..bytes.len()].copy_from_slice(bytes);}
    let mut inner=Sha256::new();inner.update(block.map(|b|b^0x36));inner.update(message.as_bytes());
    let mut outer=Sha256::new();outer.update(block.map(|b|b^0x5c));outer.update(inner.finalize());
    format!("{:x}",outer.finalize())
}
fn interop_offer_id(key:&str,partner:&str,v:RentalVehicle,start:&str,end:&str,driver:bool,total:i64,expiry:i64)->String{
    let raw=format!("v1.{}.{}.{}.{}.{}.{}",v.id,start,end,if driver{1}else{0},total,expiry);
    format!("{}.{}",raw,interop_signature(key,&format!("offer-v1:{partner}:{raw}")))
}
fn interop_offer_parse(key:&str,partner:&str,id:&str)->Option<(RentalVehicle,String,String,bool,i64,i64)>{
    if id.len()>400{return None;}
    let (raw,sig)=id.rsplit_once('.')?;
    if !interop_equal(sig,&interop_signature(key,&format!("offer-v1:{partner}:{raw}"))){return None;}
    let p:Vec<_>=raw.split('.').collect();
    if p.len()!=7||p[0]!="v1"{return None;}
    let v=rental_vehicle(p[1])?;let start=p[2].to_string();let end=p[3].to_string();
    let driver=match p[4]{"0"=>false,"1"=>true,_=>return None};
    let total=p[5].parse::<i64>().ok()?;let expiry=p[6].parse::<i64>().ok()?;
    let days=rental_dates(&start,&end)?;
    if expiry<=interop_now()||total!=rental_price(v,days,driver)||(driver&&v.kind!="mobil"){return None;}
    Some((v,start,end,driver,total,days))
}
fn interop_payment_enabled(env:&Env)->bool{
    env.var("INTEROP_SIMULATED_PAYMENT_ENABLED").ok().is_some_and(|v|v.to_string()=="true")
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InteropPayment { method:String, reference:String, amount:i64 }
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InteropConfirmPayment { payment:InteropPayment }
#[derive(Deserialize)]
struct InteropPaymentReceipt { reference:String, amount:i64, confirm_key:String, created_at:String }
async fn interop_payment_receipt(db:&D1Database,id:&str)->Result<Option<InteropPaymentReceipt>>{
    db.prepare("SELECT reference,amount,confirm_key,created_at FROM interop_simulated_payments WHERE hold_id=?1").bind(&[d1val(id)])?.first::<InteropPaymentReceipt>(None).await
}
fn interop_key(req:&Request)->Option<String>{
    let k=req.headers().get("Idempotency-Key").ok()??;
    if (16..=100).contains(&k.len())&&k.bytes().all(|x|x.is_ascii_alphanumeric()||x==b'-'||x==b'_'){Some(k)}else{None}
}
fn interop_cancel_enabled(env:&Env)->bool{
    env.var("INTEROP_CANCEL_ENABLED").ok().is_some_and(|v|v.to_string()=="true")
}
// Explicit provider policy required. No default monetary refund is invented.
fn interop_refund_percent(env:&Env)->Option<i64>{
    let v=env.var("INTEROP_CANCEL_REFUND_PERCENT").ok()?.to_string().parse::<i64>().ok()?;
    (0..=100).contains(&v).then_some(v)
}
async fn interop_cancel_ready(db:&D1Database)->bool{
    db.prepare("SELECT hold_id FROM interop_cancellations LIMIT 1").first::<Value>(None).await.is_ok()
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InteropRefundRequest { method:String, reference:String }
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InteropCancelRequest { reason:String, refund:InteropRefundRequest }
#[derive(Deserialize)]
struct InteropCancellation { hold_id:String, fingerprint:String, refund_amount:i64, payment_state:String }
async fn interop_cancel_lookup(db:&D1Database,partner:&str,key:&str)->Result<Option<InteropCancellation>>{
    db.prepare("SELECT hold_id,fingerprint,refund_amount,payment_state FROM interop_cancellations WHERE partner_id=?1 AND idem_key=?2")
        .bind(&[d1val(partner),d1val(key)])?.first::<InteropCancellation>(None).await
}
async fn cancel_wire_ready(db:&D1Database)->bool{db.prepare("SELECT hold_id FROM interop_cancel_wire LIMIT 1").first::<Value>(None).await.is_ok()}
async fn cancel_wire_state(db:&D1Database,row:&InteropCancellation)->String{
 if row.payment_state!="not_applicable"{return row.payment_state.clone();}
 match db.prepare("SELECT payment_state FROM interop_cancel_wire WHERE hold_id=?1").bind(&[d1val(&row.hold_id)]){
  Ok(stmt)=>stmt.first::<Value>(None).await.ok().flatten().and_then(|v|v["payment_state"].as_str().map(str::to_owned)).unwrap_or_else(||row.payment_state.clone()),
  Err(_)=>row.payment_state.clone(),
 }
}
async fn interop_cancel_result(db:&D1Database,row:InteropCancellation,id:&str,fp:&str)->Result<Response>{
    if row.hold_id!=id||row.fingerprint!=fp{return error(409,"IDEMPOTENCY_CONFLICT","Cancellation key already used.");}
    Response::from_json(&json!({"reservationState":"cancelled","paymentState":cancel_wire_state(db,&row).await,"refundAmount":row.refund_amount}))
}
async fn interop_cancel(mut req:Request,env:&Env,db:&D1Database,partner:&str,old:&InteropHoldRow)->Result<Response>{
    let Some(key)=interop_key(&req) else{return error(400,"IDEMPOTENCY_REQUIRED","Valid Idempotency-Key required.");};
    if !req.headers().get("Content-Type")?.is_some_and(|v|v.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json")){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Use application/json.");
    }
    let raw=req.bytes().await?;
    if raw.len()>MAX_BODY{return error(413,"TOO_LARGE","Request too large.");}
    let Ok(input)=serde_json::from_slice::<InteropCancelRequest>(&raw) else{return error(400,"BAD_JSON","Invalid cancellation.");};
    if input.reason!="customer_request"||input.refund.method!="simulated"||!(1..=64).contains(&input.refund.reference.len())||
       !input.refund.reference.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_'){
        return error(400,"BAD_JSON","Invalid cancellation.");
    }
    if !interop_cancel_ready(db).await{return error(503,"INTEROP_NOT_CONFIGURED","Cancellation journal missing.");}
    let id=&old.hold_id;
    let fp=staff_digest(&json!([input.reason,input.refund.method,input.refund.reference]).to_string());
    if let Some(row)=interop_cancel_lookup(db,partner,&key).await?{return interop_cancel_result(db,row,id,&fp).await;}
    if !cancel_wire_ready(db).await{return error(503,"INTEROP_NOT_CONFIGURED","Cancellation wire migration missing.");}
    if !interop_cancel_enabled(env){return error(503,"INTEROP_NOT_CONFIGURED","Cancellation is not enabled.");}
    if old.state!="reserved"{return error(409,"CANCEL_NOT_ALLOWED","Only confirmed reservations can be cancelled.");}
    let pct=interop_refund_percent(env).unwrap_or(-1);
    let now=now_iso();
    // Recheck reservation, local date, original receipt, staff payment channel and ownership
    // inside the same D1 transaction. A legacy unpaid reservation has no refund.
    let insert=db.prepare("INSERT INTO interop_cancellations(partner_id,idem_key,hold_id,fingerprint,refund_amount,payment_state,created_at)
      SELECT h.partner_id,?1,h.hold_id,?2,
        CASE WHEN o.payment_status='paid' THEN h.total_price*?3/100 ELSE 0 END,
        CASE WHEN o.payment_status='unpaid' THEN 'not_applicable'
          WHEN ?3=100 OR (h.total_price*?3/100=h.total_price) THEN 'refunded'
          WHEN h.total_price*?3/100>0 THEN 'partially_refunded' ELSE 'paid' END,?4
      FROM interop_holds h JOIN rental_bookings b ON b.booking_id=h.booking_id
      JOIN rental_booking_options o ON o.booking_id=b.booking_id
      LEFT JOIN interop_simulated_payments p ON p.hold_id=h.hold_id
      WHERE h.hold_id=?5 AND h.partner_id=?6 AND h.state='reserved'
        AND b.status IN ('recorded','contacted','confirmed') AND b.start_date=h.start_date
        AND b.start_date>date('now','+7 hours') AND b.total_price=h.total_price
        AND ((o.payment_status='unpaid' AND p.hold_id IS NULL AND o.paid_at IS NULL AND o.paid_by IS NULL)
          OR (o.payment_status='paid' AND o.paid_by='interop:'||h.partner_id AND o.paid_at IS NOT NULL
              AND p.amount=h.total_price AND ?3 BETWEEN 0 AND 100))
      ON CONFLICT DO NOTHING")
      .bind(&[d1val(&key),d1val(&fp),d1num(pct),d1val(&now),d1val(id),d1val(partner)])?;
    let booking=db.prepare("UPDATE rental_bookings SET status='cancelled' WHERE booking_id=?1
      AND status IN ('recorded','contacted','confirmed') AND EXISTS(SELECT 1 FROM interop_cancellations
      WHERE partner_id=?2 AND idem_key=?3 AND hold_id=?4 AND fingerprint=?5)")
      .bind(&[d1val(&old.booking_id),d1val(partner),d1val(&key),d1val(id),d1val(&fp)])?;
    let hold=db.prepare("UPDATE interop_holds SET state='cancelled',customer_name=NULL,customer_phone=NULL,updated_at=?1
      WHERE hold_id=?2 AND partner_id=?3 AND state='reserved' AND EXISTS(SELECT 1 FROM interop_cancellations
      WHERE partner_id=?3 AND idem_key=?4 AND hold_id=?2 AND fingerprint=?5)
      AND EXISTS(SELECT 1 FROM rental_bookings WHERE booking_id=interop_holds.booking_id AND status='cancelled')")
      .bind(&[d1val(&now),d1val(id),d1val(partner),d1val(&key),d1val(&fp)])?;
    db.batch(vec![insert,booking,hold]).await?;
    if let Some(row)=interop_cancel_lookup(db,partner,&key).await?{return interop_cancel_result(db,row,id,&fp).await;}
    error(409,"CANCEL_NOT_ALLOWED","Reservation or payment evidence is not eligible for cancellation.")
}
async fn interop_capabilities(req:Request,env:Env)->Result<Response>{
    if interop_auth(&req,&env).is_none(){return error(401,"UNAUTHORIZED","Partner token required.");}
    if interop_signing_key(&env).is_none(){return error(503,"INTEROP_NOT_CONFIGURED","Offer signing key missing.");}
    let db=env.d1("DB")?;
    // A missing schema must fail closed rather than advertise usable holds.
    db.prepare("SELECT hold_id FROM interop_holds LIMIT 1").first::<Value>(None).await?;
    let pay=interop_payment_enabled(&env)&&db.prepare("SELECT hold_id FROM interop_simulated_payments LIMIT 1").first::<Value>(None).await.is_ok();
    let mut result=json!({"contract":"0.2.0","provider":"transport","entityTypes":["vehicle_rental"],"holds":true,"holdTtlMinutes":15,"durableStorage":true,"location":"region","requiredCustomerFields":["name","phone"],"optionalCustomerFields":["email"],"maxQuantity":1,"paymentSupported":pay,"paymentMode":if pay{"simulated"}else{"none"}});
    if interop_cancel_enabled(&env)&&interop_refund_percent(&env).is_some()&&interop_cancel_ready(&db).await&&cancel_wire_ready(&db).await{result["cancelSupported"]=json!(true);}
    if canonical_booking_feed_ready(&env,&db).await{result["bookingEvents"]=json!(true);}
    Response::from_json(&result)
}
async fn interop_offers(req:Request,env:Env)->Result<Response>{
    let Some(partner)=interop_auth(&req,&env) else{return error(401,"UNAUTHORIZED","Partner token required.");};
    let Some(secret)=interop_signing_key(&env) else{return error(503,"INTEROP_NOT_CONFIGURED","Offer signing key missing.");};
    let start=q(&req,"startDate").unwrap_or_default();let end=q(&req,"endDate").unwrap_or_default();
    let Some(days)=rental_dates(&start,&end) else{return error(400,"INVALID_DATES","Invalid inclusive rental period.");};
    let kind=q(&req,"type").unwrap_or_else(||"all".into());let driver=q(&req,"withDriver").unwrap_or_else(||"false".into());
    let units=q(&req,"quantity").or_else(||q(&req,"units")).unwrap_or_else(||"1".into());
    let Ok(quantity)=units.parse::<i64>() else{return error(400,"INVALID_FILTER","quantity must be a positive integer.");};
    if quantity<1||!["all","mobil","motor"].contains(&kind.as_str())||!["true","false"].contains(&driver.as_str())||q(&req,"entityType").is_some_and(|s|s!="vehicle_rental"){return error(400,"INVALID_FILTER","One vehicle per hold; invalid filter.");}
    let limit=match q(&req,"limit") {
        None=>Some(50),
        Some(value)=>match value.parse::<usize>() {
            Ok(n) if n>0=>Some(n.min(100)),
            _=>return error(400,"INVALID_FILTER","limit must be a positive integer."),
        }
    };
    let driver=driver=="true";
    let db=env.d1("DB")?;
    let taken=db.prepare("SELECT vehicle_id,COUNT(*) AS used FROM rental_inventory_commitments WHERE start_date<=?1 AND end_date>=?2 GROUP BY vehicle_id").bind(&[d1val(&end),d1val(&start)])?.all().await?.results::<RentalUsedRow>()?;
    let stocks=db.prepare("SELECT vehicle_id,stock FROM rental_stock_overrides").all().await?.results::<RentalStockOverride>()?;
    let expires=interop_now()+5*60*1000;
    let mut offers=Vec::new();
    for v in RENTAL_VEHICLES{
        if quantity>1||(kind!="all"&&kind!=v.kind)||(driver&&v.kind!="mobil"){continue;} // one vehicle per hold: a larger quantity matches nothing
        let remaining=(stocks.iter().find(|s|s.vehicle_id==v.id).map(|s|s.stock).unwrap_or(v.stock)-taken.iter().find(|s|s.vehicle_id==v.id).map(|s|s.used).unwrap_or(0)).max(0);
        if remaining==0{continue;}
        let total=rental_price(v,days,driver);
        let mut offer=rental_vehicle_json(v,&start,&end,days,driver,remaining);
        offer["offerId"]=json!(interop_offer_id(&secret,&partner,v,&start,&end,driver,total,expires));
        offer["expiresAt"]=json!(interop_iso(expires));offer["point"]=Value::Null;
        offer["units"]=json!(1);offer["quantity"]=json!(1);
        offer["period"]=json!({"startDate":start,"endDate":end});offer["remaining"]=json!(remaining);
        offer["location"]=json!({"lat":null,"lng":null});
        offer["attributes"]=json!({"vehicleType":v.kind,"transmission":v.transmission,"withDriver":driver,"capacity":v.seats});
        offers.push(offer);
    }
    if let Some(limit)=limit{offers.truncate(limit);}
    Response::from_json(&json!({"provider":"transport","generatedAt":interop_iso(interop_now()),"offers":offers}))
}
#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct InteropCustomer{
    name:String, phone:String,
    #[serde(skip_serializing_if="Option::is_none")]
    email:Option<String>,
}
#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct InteropHoldInput{
    offer_id:String,
    #[serde(skip_serializing_if="Option::is_none")]
    quantity:Option<i64>,
    external_ref:String,
    #[serde(default)]
    consent:bool,
    customer:InteropCustomer,
    #[serde(skip_serializing_if="Option::is_none")]
    notes:Option<String>,
}
#[derive(Deserialize)]
struct InteropHoldRow{hold_id:String,request_fingerprint:String,idempotency_key:String,external_ref:String,offer_id:String,vehicle_id:String,start_date:String,end_date:String,with_driver:i64,total_price:i64,state:String,expires_at_ms:i64,booking_id:String}
async fn interop_read(db:&D1Database,partner:&str,id:&str)->Result<Option<InteropHoldRow>>{
    db.prepare("SELECT hold_id,request_fingerprint,idempotency_key,external_ref,offer_id,vehicle_id,start_date,end_date,with_driver,total_price,state,expires_at_ms,booking_id FROM interop_holds WHERE partner_id=?1 AND hold_id=?2").bind(&[d1val(partner),d1val(id)])?.first::<InteropHoldRow>(None).await
}
async fn interop_by_key(db:&D1Database,partner:&str,key:&str,external:&str)->Result<Option<InteropHoldRow>>{
    db.prepare("SELECT hold_id,request_fingerprint,idempotency_key,external_ref,offer_id,vehicle_id,start_date,end_date,with_driver,total_price,state,expires_at_ms,booking_id FROM interop_holds WHERE partner_id=?1 AND (idempotency_key=?2 OR external_ref=?3) ORDER BY CASE WHEN idempotency_key=?2 THEN 0 ELSE 1 END LIMIT 1").bind(&[d1val(partner),d1val(key),d1val(external)])?.first::<InteropHoldRow>(None).await
}
async fn interop_value(db:&D1Database,r:&InteropHoldRow)->Result<Value>{
    let mut state=if r.state=="awaiting_payment"&&r.expires_at_ms<=interop_now(){"expired".to_string()}else{r.state.clone()};
    let mut payment="unpaid".to_string();let mut fulfillment="not_assigned".to_string();
    let mut voucher=Value::Null;
    if state=="reserved"{
        if let Some(b)=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1").bind(&[d1val(&r.booking_id)])?.first::<RentalBookingRow>(None).await?{
            fulfillment=b.status.clone();if b.status=="cancelled"{state="cancelled".into();}
            if let Some(o)=rental_options_row(db,&r.booking_id).await?{payment=o.payment_status;}
            let mut channel="pickup";
            if payment=="paid"{
                if let Some(o)=rental_options_row(db,&r.booking_id).await?{if o.paid_by.as_deref().is_some_and(|s|s.starts_with("interop:")){channel="partner_simulated";}}
            }
            let note=if channel=="partner_simulated"{"Simulated partner payment recorded; staff confirms vehicle assignment separately."}else if payment=="paid"{"Payment recorded by staff; vehicle assignment is separate."}else{"Payment at pickup; staff confirms vehicle assignment separately."};
            voucher=json!({"code":r.booking_id,"note":note,"bookingId":r.booking_id,"vehicleId":r.vehicle_id,"startDate":r.start_date,"endDate":r.end_date,"withDriver":r.with_driver==1,"totalPrice":r.total_price,"currency":"IDR","priceType":"SIMULATED","simulation":true,"paymentInstruction":note,"paymentChannel":channel});
        }else{return Err(Error::RustError("Reserved hold without linked booking".into()));}
    }
    let mut result=json!({"holdId":r.hold_id,"externalRef":r.external_ref,"offerId":r.offer_id,"provider":"transport","resourceId":r.vehicle_id,"startDate":r.start_date,"endDate":r.end_date,"withDriver":r.with_driver==1,"totalPrice":r.total_price,"currency":"IDR","priceType":"SIMULATED","simulation":true,"reservationState":state,"paymentState":payment,"fulfillmentState":fulfillment,"expiresAt":interop_iso(r.expires_at_ms),"voucher":voucher});
    let mut cancelled_paid=false;
    if state=="cancelled"&&interop_cancel_ready(db).await{
        if let Some(row)=db.prepare("SELECT hold_id,fingerprint,refund_amount,payment_state FROM interop_cancellations WHERE hold_id=?1").bind(&[d1val(&r.hold_id)])?.first::<InteropCancellation>(None).await?{
            cancelled_paid=matches!(row.payment_state.as_str(),"paid"|"refunded"|"partially_refunded");
            result["paymentState"]=json!(cancel_wire_state(db,&row).await);result["refundAmount"]=json!(row.refund_amount);
            result.as_object_mut().unwrap().remove("voucher");
        }
    }
    if voucher.is_null(){result.as_object_mut().unwrap().remove("voucher");}
    // The receipt is persisted atomically with partner payment, and the hold lookup
    // has already been scoped to its owning partner. Do not expose the confirm key
    // or invent a receipt for staff payments / unpaid reservations.
    if state=="reserved"&&payment=="paid"||cancelled_paid{
        if let Some(receipt)=interop_payment_receipt(db,&r.hold_id).await?{
            if receipt.amount!=r.total_price{return Err(Error::RustError("Payment receipt amount mismatch".into()));}
            result["payment"]=json!({"method":"simulated","reference":receipt.reference,"amount":receipt.amount,"paidAt":receipt.created_at});
        }else if cancelled_paid{return Err(Error::RustError("Cancelled paid reservation without receipt".into()));}
    }
    Ok(result)
}
async fn interop_create(mut req:Request,env:Env)->Result<Response>{
    let Some(partner)=interop_auth(&req,&env) else{return error(401,"UNAUTHORIZED","Partner token required.");};
    let Some(secret)=interop_signing_key(&env) else{return error(503,"INTEROP_NOT_CONFIGURED","Offer signing key missing.");};
    let Some(key)=interop_key(&req) else{return error(400,"IDEMPOTENCY_REQUIRED","Valid Idempotency-Key required.");};
    if req.headers().get("Content-Type")?.map(|v|!v.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){return error(415,"UNSUPPORTED_MEDIA_TYPE","Use application/json.");}
    let bytes=req.bytes().await?;if bytes.len()>MAX_BODY{return error(413,"TOO_LARGE","Request too large.");}
    let Ok(input)=serde_json::from_slice::<InteropHoldInput>(&bytes) else{return error(400,"BAD_JSON","Invalid hold request.");};
    let ext=&input.external_ref;
    if !input.consent{return error(400,"CONSENT_REQUIRED","consent must be true before customer data is sent.");}
    if input.quantity.is_some_and(|n|n!=1){return error(400,"INVALID_QUANTITY","Only one vehicle per hold (see capabilities.maxQuantity).");}
    if input.notes.as_ref().is_some_and(|n|n.chars().count()>500)||input.customer.email.as_ref().is_some_and(|e|e.chars().count()>120){return error(400,"INVALID_CUSTOMER","notes or email too long.");}
    let name=input.customer.name.trim();let phone=input.customer.phone.trim();
    if !(2..=100).contains(&name.chars().count())||!(9..=20).contains(&phone.len())||!phone.chars().all(|c|c.is_ascii_digit()||c=='+'||c==' '||c=='-'){return error(400,"INVALID_CUSTOMER","Name and contact required.");}
    let fp=staff_digest(&serde_json::to_string(&input).unwrap_or_default());
    let db=env.d1("DB")?;
    if let Some(old)=interop_by_key(&db,&partner,&key,ext).await?{
        if old.request_fingerprint!=fp||old.idempotency_key!=key{return error(409,"IDEMPOTENCY_CONFLICT","Reference or key reused.");}
        return json_status(&interop_value(&db,&old).await?,200);
    }
    if !(1..=64).contains(&ext.len())||!ext.bytes().all(|c|c.is_ascii_alphanumeric()||b"-_".contains(&c)){return error(400,"INVALID_HOLD","externalRef must be 1-64 characters of A-Z a-z 0-9 - _.");}
    let Some((v,start,end,driver,total,days))=interop_offer_parse(&secret,&partner,&input.offer_id) else{return error(422,"INVALID_OFFER","Offer expired or invalid; obtain a new offer.");};
    let id=format!("IH-{}",Uuid::new_v4().simple());let booking=format!("RT-{}",Uuid::new_v4().simple().to_string()[..10].to_uppercase());
    let now=now_iso();let expiry=interop_now()+HOLD_MS;
    let sql="INSERT INTO interop_holds(hold_id,partner_id,idempotency_key,request_fingerprint,external_ref,offer_id,vehicle_id,start_date,end_date,with_driver,customer_name,customer_phone,rental_days,total_price,expires_at_ms,booking_id,created_at,updated_at)
       SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17
       WHERE (SELECT COUNT(*) FROM rental_inventory_commitments WHERE vehicle_id=?7 AND start_date<=?9 AND end_date>=?8)<COALESCE((SELECT stock FROM rental_stock_overrides WHERE vehicle_id=?7),?18)
       ON CONFLICT DO NOTHING";
    db.prepare(sql).bind(&[d1val(&id),d1val(&partner),d1val(&key),d1val(&fp),d1val(ext),d1val(&input.offer_id),d1val(v.id),d1val(&start),d1val(&end),d1num(driver as i64),d1val(name),d1val(phone),d1num(days),d1num(total),d1num(expiry),d1val(&booking),d1val(&now),d1num(v.stock)])?.run().await?;
    if let Some(row)=interop_read(&db,&partner,&id).await?{return json_status(&interop_value(&db,&row).await?,201);}
    if let Some(old)=interop_by_key(&db,&partner,&key,ext).await?{
        if old.request_fingerprint!=fp||old.idempotency_key!=key{return error(409,"IDEMPOTENCY_CONFLICT","Reference or key reused.");}
        return json_status(&interop_value(&db,&old).await?,200);
    }
    error(409,"NOT_AVAILABLE","Vehicle unavailable.")
}
async fn interop_action(mut req:Request,env:Env,id:&str,action:&str)->Result<Response>{
    let Some(partner)=interop_auth(&req,&env) else{return error(401,"UNAUTHORIZED","Partner token required.");};
    if action!="get"&&interop_key(&req).is_none(){return error(400,"IDEMPOTENCY_REQUIRED","Valid Idempotency-Key required.");}
    let db=env.d1("DB")?;
    let Some(old)=interop_read(&db,&partner,id).await? else{return error(404,"NOT_FOUND","Hold not found.");};
    if action=="cancel"{return interop_cancel(req,&env,&db,&partner,&old).await;}
    let now=now_iso();
    if action=="confirm"{
        // Optional, capability-gated simulation extension matching Wisata's confirm shape.
        // Existing empty-body confirmations remain unpaid and preserve the official six routes.
        let confirm_key=interop_key(&req).unwrap_or_default();
        let raw=req.bytes().await?;
        if raw.len()>MAX_BODY{return error(413,"TOO_LARGE","Request too large.");}
        let mut requested:Option<InteropPayment>=None;
        if !raw.is_empty(){
            let Ok(value)=serde_json::from_slice::<Value>(&raw) else{return error(400,"BAD_JSON","Invalid confirmation.");};
            if value!=json!({}){
                let Ok(input)=serde_json::from_value::<InteropConfirmPayment>(value) else{return error(400,"INVALID_PAYMENT","Invalid simulated payment.");};
                if !interop_payment_enabled(&env){return error(503,"INTEROP_NOT_CONFIGURED","Simulated partner payment is not enabled.");}
                let pay=input.payment;
                if pay.method!="simulated"||pay.amount!=old.total_price||pay.reference.len()<16||pay.reference.len()>100||!pay.reference.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_'){
                    return error(400,"INVALID_PAYMENT","Payment must match the hold price and use a valid simulation reference.");
                }
                requested=Some(pay);
            }
        }
        if let Some(pay)=&requested{
            if let Some(receipt)=interop_payment_receipt(&db,id).await?{
                if receipt.reference!=pay.reference||receipt.amount!=pay.amount||receipt.confirm_key!=confirm_key{return error(409,"IDEMPOTENCY_CONFLICT","Simulated payment reference already recorded.");}
            }
            // A confirmed but unpaid reservation can be paid later by its owning partner.
            // The receipt insert below checks the active booking and unpaid state atomically.
        }
        // D1 batch is atomic. Only a live awaiting hold can transition, and its booking
        // uses the preallocated unique ID. The inventory view then counts the booking, not the hold.
        let cutoff=interop_now();
        let a=db.prepare("UPDATE interop_holds SET state='reserved',updated_at=?1 WHERE hold_id=?2 AND partner_id=?3 AND state='awaiting_payment' AND expires_at_ms>?4")
          .bind(&[d1val(&now),d1val(id),d1val(&partner),d1num(cutoff)])?;
        let token=gen_token();
        let b=db.prepare("INSERT INTO rental_bookings(booking_id,access_token,idempotency_key,request_fingerprint,vehicle_id,start_date,end_date,with_driver,customer_name,customer_phone,rental_days,total_price,status,created_at)
            SELECT booking_id,?1,'interop-'||hold_id,request_fingerprint,vehicle_id,start_date,end_date,with_driver,customer_name,customer_phone,rental_days,total_price,'recorded',?2 FROM interop_holds
            WHERE hold_id=?3 AND partner_id=?4 AND state='reserved' AND customer_name IS NOT NULL
            AND NOT EXISTS(SELECT 1 FROM rental_bookings WHERE booking_id=interop_holds.booking_id)")
          .bind(&[d1val(&token),d1val(&now),d1val(id),d1val(&partner)])?;
        let c=db.prepare("INSERT INTO rental_booking_options(booking_id,payment_method,updated_at) SELECT h.booking_id,'cash_on_pickup',?1 FROM interop_holds h JOIN rental_bookings b ON b.booking_id=h.booking_id WHERE h.hold_id=?2 AND h.partner_id=?3 AND h.state='reserved' ON CONFLICT(booking_id) DO NOTHING")
          .bind(&[d1val(&now),d1val(id),d1val(&partner)])?;
        let d=db.prepare("UPDATE interop_holds SET customer_name=NULL,customer_phone=NULL WHERE hold_id=?1 AND partner_id=?2 AND state='reserved'")
          .bind(&[d1val(id),d1val(&partner)])?;
        if let Some(pay)=&requested{
            let receipt=db.prepare("INSERT INTO interop_simulated_payments(hold_id,reference,amount,confirm_key,created_at) SELECT hold_id,?1,?2,?3,?4 FROM interop_holds h WHERE hold_id=?5 AND partner_id=?6 AND ((state='awaiting_payment' AND expires_at_ms>?7) OR (state='reserved' AND EXISTS(SELECT 1 FROM rental_bookings b JOIN rental_booking_options o ON o.booking_id=b.booking_id WHERE b.booking_id=h.booking_id AND b.status IN ('recorded','confirmed') AND o.payment_status='unpaid'))) ON CONFLICT(hold_id) DO NOTHING")
                .bind(&[d1val(&pay.reference),d1num(pay.amount),d1val(&confirm_key),d1val(&now),d1val(id),d1val(&partner),d1num(cutoff)])?;
            // The receipt and reservation commit together; do not update unrelated or previously unpaid bookings.
            let paid=db.prepare("UPDATE rental_booking_options SET payment_status='paid',paid_at=?1,paid_by=?2,updated_at=?1 WHERE payment_status='unpaid' AND booking_id IN (SELECT h.booking_id FROM interop_holds h JOIN interop_simulated_payments p ON p.hold_id=h.hold_id WHERE h.hold_id=?3 AND h.partner_id=?4 AND h.state='reserved' AND p.reference=?5 AND p.confirm_key=?6 AND EXISTS(SELECT 1 FROM rental_bookings b WHERE b.booking_id=h.booking_id AND b.status IN ('recorded','confirmed')))")
                .bind(&[d1val(&now),d1val(&format!("interop:{}",partner)),d1val(id),d1val(&partner),d1val(&pay.reference),d1val(&confirm_key)])?;
            db.batch(vec![receipt,a,b,c,paid,d]).await?;
            if let Some(row)=interop_read(&db,&partner,id).await?{
                if row.state=="reserved"{
                    let stored=interop_payment_receipt(&db,id).await?;
                    if !stored.is_some_and(|p|p.reference==pay.reference&&p.amount==pay.amount&&p.confirm_key==confirm_key){return error(409,"IDEMPOTENCY_CONFLICT","Reservation was confirmed with different payment terms.");}
                }
            }
        }else{db.batch(vec![a,b,c,d]).await?;}
    }else if action=="release"{
        if old.state=="reserved"{return error(409,"ALREADY_CONFIRMED","Confirmed hold cannot be released.");}
        db.prepare("UPDATE interop_holds SET state='cancelled',customer_name=NULL,customer_phone=NULL,updated_at=?1 WHERE hold_id=?2 AND partner_id=?3 AND state='awaiting_payment' AND expires_at_ms>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)")
          .bind(&[d1val(&now),d1val(id),d1val(&partner)])?.run().await?;
    }
    db.prepare("UPDATE interop_holds SET state='expired',customer_name=NULL,customer_phone=NULL,updated_at=?1 WHERE hold_id=?2 AND partner_id=?3 AND state='awaiting_payment' AND expires_at_ms<=?4")
      .bind(&[d1val(&now),d1val(id),d1val(&partner),d1num(interop_now())])?.run().await?;
    let row=interop_read(&db,&partner,id).await?.ok_or_else(||Error::RustError("Hold disappeared".into()))?;
    if action=="release"&&row.state=="reserved"{return error(409,"ALREADY_CONFIRMED","Confirmed hold cannot be released.");}
    if action=="confirm"&&row.state!="reserved"{
        return match row.state.as_str(){
            "expired"=>error(409,"HOLD_EXPIRED","Hold expired before confirmation."),
            "cancelled"=>error(409,"HOLD_RELEASED","Hold was released."),
            _=>error(409,"HOLD_NOT_ACTIVE","Hold is no longer active."),
        };
    }
    json_status(&interop_value(&db,&row).await?,200)
}
