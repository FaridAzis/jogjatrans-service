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
fn interop_auth(req:&Request,env:&Env)->Option<String>{
    let header=req.headers().get("Authorization").ok()??;
    let token=header.strip_prefix("Bearer ")?;
    if token.len()<24||token.len()>256{return None;}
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
    for name in ["INTEROP_PARTNER_HOTEL_TOKEN","INTEROP_PARTNER_WISATA_TOKEN","INTEROP_PARTNER_ITINERARY_TOKEN","INTEROP_CHECKER_A_TOKEN","INTEROP_CHECKER_B_TOKEN"]{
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
fn interop_key(req:&Request)->Option<String>{
    let k=req.headers().get("Idempotency-Key").ok()??;
    if (16..=100).contains(&k.len())&&k.bytes().all(|x|x.is_ascii_alphanumeric()||x==b'-'||x==b'_'){Some(k)}else{None}
}
async fn interop_capabilities(req:Request,env:Env)->Result<Response>{
    if interop_auth(&req,&env).is_none(){return error(401,"UNAUTHORIZED","Partner token required.");}
    if interop_signing_key(&env).is_none(){return error(503,"INTEROP_NOT_CONFIGURED","Offer signing key missing.");}
    let db=env.d1("DB")?;
    // A missing schema must fail closed rather than advertise usable holds.
    db.prepare("SELECT hold_id FROM interop_holds LIMIT 1").first::<Value>(None).await?;
    Response::from_json(&json!({"contract":"0.2.0","provider":"transport","entityTypes":["vehicle_rental"],"holds":true,"holdTtlMinutes":15,"durableStorage":true,"location":"region","requiredCustomerFields":["name","phone"],"optionalCustomerFields":["email"],"maxQuantity":1,"paymentSupported":false}))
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
            voucher=json!({"code":r.booking_id,"note":"Payment at pickup; staff confirms vehicle assignment separately.","bookingId":r.booking_id,"vehicleId":r.vehicle_id,"startDate":r.start_date,"endDate":r.end_date,"withDriver":r.with_driver==1,"totalPrice":r.total_price,"currency":"IDR","priceType":"SIMULATED","simulation":true,"paymentInstruction":"Payment at pickup; staff confirms vehicle assignment separately."});
        }else{return Err(Error::RustError("Reserved hold without linked booking".into()));}
    }
    let mut result=json!({"holdId":r.hold_id,"externalRef":r.external_ref,"offerId":r.offer_id,"provider":"transport","resourceId":r.vehicle_id,"startDate":r.start_date,"endDate":r.end_date,"withDriver":r.with_driver==1,"totalPrice":r.total_price,"currency":"IDR","priceType":"SIMULATED","simulation":true,"reservationState":state,"paymentState":payment,"fulfillmentState":fulfillment,"expiresAt":interop_iso(r.expires_at_ms),"voucher":voucher});
    if voucher.is_null(){result.as_object_mut().unwrap().remove("voucher");}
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
async fn interop_action(req:Request,env:Env,id:&str,action:&str)->Result<Response>{
    let Some(partner)=interop_auth(&req,&env) else{return error(401,"UNAUTHORIZED","Partner token required.");};
    if action!="get"&&interop_key(&req).is_none(){return error(400,"IDEMPOTENCY_REQUIRED","Valid Idempotency-Key required.");}
    let db=env.d1("DB")?;
    let Some(old)=interop_read(&db,&partner,id).await? else{return error(404,"NOT_FOUND","Hold not found.");};
    let now=now_iso();
    if action=="confirm"{
        // D1 batch is atomic. Only a live awaiting hold can transition, and its booking
        // uses the preallocated unique ID. The inventory view then counts the booking, not the hold.
        let a=db.prepare("UPDATE interop_holds SET state='reserved',updated_at=?1 WHERE hold_id=?2 AND partner_id=?3 AND state='awaiting_payment' AND expires_at_ms>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)")
          .bind(&[d1val(&now),d1val(id),d1val(&partner)])?;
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
        db.batch(vec![a,b,c,d]).await?;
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
