// Read-only durable rental event feed, separately scoped from reservation APIs.
fn booking_event_authorized(req:&Request,env:&Env)->bool{
    let Ok(Some(header))=req.headers().get("Authorization") else{return false;};
    let Some(token)=header.strip_prefix("Bearer ") else{return false;};
    if !(32..=256).contains(&token.len()){return false;}
    let Ok(secret)=env.secret("BOOKING_EVENT_FEED_KEYS") else{return false;};
    let raw=secret.to_string();
    let mut keys:std::collections::HashMap<&str,&str>=std::collections::HashMap::new();
    for item in raw.split(',').map(str::trim).filter(|s|!s.is_empty()){
        let Some((peer,key))=item.split_once(':') else{return false;};
        let key=key.trim();
        if !matches!(peer,"hotel"|"wisata")||!(32..=256).contains(&key.len())||keys.values().any(|v|interop_equal(v,key)){return false;}
        if keys.insert(peer,key).is_some(){return false;}
    }
    keys.values().fold(false,|found,key|found|interop_equal(key,token))
}
#[derive(Deserialize)]
struct RentalEventRow{
    sequence:i64,event_type:String,resource_id:String,visit_date:String,end_date:String,quantity:i64,status:String,
    previous_date:Option<String>,previous_status:Option<String>,payment_state:String,occurred_at:String,
}
async fn rental_booking_events(req:Request,env:Env)->Result<Response>{
    if !booking_event_authorized(&req,&env){return error(401,"UNAUTHORIZED","Booking event credential required");}
    let url=req.url()?;
    let mut after=0i64;let mut limit=50i64;
    for (k,v) in url.query_pairs(){
        let target=match k.as_ref(){"after"=>&mut after,"limit"=>&mut limit,_=>continue};
        if v.is_empty()||!v.bytes().all(|b|b.is_ascii_digit()){return error(400,"INVALID_CURSOR","Invalid event cursor or page size");}
        let Ok(number)=v.parse::<i64>() else{return error(400,"INVALID_CURSOR","Invalid event cursor or page size");};
        *target=number;
    }
    if !(0..=9_007_199_254_740_991).contains(&after)||!(1..=100).contains(&limit){return error(400,"INVALID_CURSOR","Invalid event cursor or page size");}
    let db=env.d1("DB")?;
    let rows=db.prepare("SELECT * FROM booking_event_outbox WHERE sequence>?1 ORDER BY sequence LIMIT ?2")
        .bind(&[d1num(after),d1num(limit+1)])?.all().await?.results::<RentalEventRow>()?;
    let events:Vec<Value>=rows.iter().take(limit as usize).map(|r|json!({
        "eventId":format!("transport:{}",r.sequence),"sequence":r.sequence,"provider":"transport","type":r.event_type,
        "resourceId":r.resource_id,"visitDate":r.visit_date,"endDate":r.end_date,"quantity":r.quantity,"status":r.status,
        "previousDate":r.previous_date,"previousStatus":r.previous_status,"paymentState":r.payment_state,"occurredAt":r.occurred_at
    })).collect();
    let next=rows.iter().take(limit as usize).last().map(|r|r.sequence).unwrap_or(after);
    Response::from_json(&json!({"events":events,"nextCursor":next,"hasMore":rows.len()>limit as usize}))
}
