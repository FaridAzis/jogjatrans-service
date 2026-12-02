// Read-only durable rental event feed, separately scoped from reservation APIs.
fn booking_event_keys(env:&Env)->Option<Vec<(String,String)>>{
    let raw=env.secret("BOOKING_EVENT_FEED_KEYS").ok()?.to_string();
    let mut keys:Vec<(String,String)>=Vec::new();
    for item in raw.split(',').map(str::trim).filter(|s|!s.is_empty()){
        let (peer,key)=item.split_once(':')?;
        let key=key.trim();
        if !matches!(peer,"hotel"|"wisata"|"itinerary")||!(32..=256).contains(&key.len())||key.bytes().any(|b|b.is_ascii_whitespace()||b.is_ascii_control())||keys.iter().any(|(p,v)|p==peer||interop_equal(v,key)){return None;}
        for name in ["INTEROP_PARTNER_HOTEL_TOKEN","INTEROP_PARTNER_WISATA_TOKEN","INTEROP_STAGING_WISATA_PARTNER_TOKEN","INTEROP_PARTNER_ITINERARY_TOKEN","INTEROP_CHECKER_A_TOKEN","INTEROP_CHECKER_B_TOKEN","INTEROP_LOG_READ_TOKEN","INTEROP_OFFER_SIGNING_KEY","HOTEL_INTEROP_TOKEN","WISATA_INTEROP_TOKEN","BOOKING_EVENT_HOTEL_TOKEN","BOOKING_EVENT_WISATA_TOKEN","BOOKING_EVENT_ITINERARY_TOKEN"]{
            if env.secret(name).is_ok_and(|v|interop_equal(key,&v.to_string())){return None;}
        }
        keys.push((peer.to_owned(),key.to_owned()));
    }
    if keys.is_empty(){None}else{Some(keys)}
}
// Separate inbound reader for the approved staging-only canonical GET window.
fn itinerary_event_scope(scope:&str,canonical:bool,scheme:&str,host:&str,method:&str,path:&str,start:&str,end:&str,now:i64)->bool{
    if scope!="staging"||!canonical||scheme!="https"||host!="jogjatrans-interop-02.jogjawisata.workers.dev"||method!="GET"||path!="/api/v1/interop/booking-events"||start.len()!=10||end.len()!=10||!start.bytes().all(|b|b.is_ascii_digit())||!end.bytes().all(|b|b.is_ascii_digit()){return false;}
    matches!((start.parse::<i64>(),end.parse::<i64>()),(Ok(s),Ok(e)) if s<=now&&now<e&&e-s<=86400)
}
fn itinerary_event_token_valid(secret:&str,token:&str,keys:&[(String,String)])->bool{
    secret.len()==64&&secret.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
        &&keys.iter().any(|(p,_)|p=="hotel")&&keys.iter().any(|(p,_)|p=="wisata")
        &&!keys.iter().any(|(p,v)|p=="itinerary"||interop_equal(v,secret))&&interop_equal(secret,token)
}
fn itinerary_event_reader(req:&Request,env:&Env,token:&str)->bool{
    let Ok(url)=req.url() else{return false;};
    let scope=env.var("BOOKING_EVENT_SCOPE").ok().map(|v|v.to_string()).unwrap_or_default();
    let canonical=env.var("BOOKING_EVENT_CANONICAL_ENABLED").ok().is_some_and(|v|v.to_string()=="true");
    let start=env.var("BOOKING_EVENT_ITINERARY_READER_START_AT").ok().map(|v|v.to_string()).unwrap_or_default();
    let end=env.var("BOOKING_EVENT_ITINERARY_READER_EXPIRES_AT").ok().map(|v|v.to_string()).unwrap_or_default();
    if req.method()!=Method::Get||!itinerary_event_scope(&scope,canonical,url.scheme(),url.host_str().unwrap_or_default(),"GET",url.path(),&start,&end,interop_now()/1000){return false;}
    let Ok(secret)=env.secret("BOOKING_EVENT_ITINERARY_READER_TOKEN") else{return false;};
    let secret=secret.to_string();
    let Some(keys)=booking_event_keys(env) else{return false;};
    if !itinerary_event_token_valid(&secret,token,&keys){return false;}
    for name in ["INTEROP_PARTNER_HOTEL_TOKEN","INTEROP_PARTNER_WISATA_TOKEN","INTEROP_STAGING_WISATA_PARTNER_TOKEN","INTEROP_PARTNER_ITINERARY_TOKEN","INTEROP_CHECKER_A_TOKEN","INTEROP_CHECKER_B_TOKEN","INTEROP_LOG_READ_TOKEN","INTEROP_OFFER_SIGNING_KEY","HOTEL_INTEROP_TOKEN","WISATA_INTEROP_TOKEN","BOOKING_EVENT_HOTEL_TOKEN","BOOKING_EVENT_WISATA_TOKEN","BOOKING_EVENT_ITINERARY_TOKEN","JOGJATRANS_STAFF_PASSWORD"]{
        if env.secret(name).is_ok_and(|v|interop_equal(&secret,&v.to_string())){return false;}
    }
    true
}
fn booking_event_authorized(req:&Request,env:&Env)->bool{
    let Ok(Some(header))=req.headers().get("Authorization") else{return false;};
    let Some(token)=header.strip_prefix("Bearer ") else{return false;};
    if !(32..=256).contains(&token.len()){return false;}
    itinerary_event_reader(req,env,token)||booking_event_keys(env).is_some_and(|keys|keys.iter().fold(false,|found,(_,key)|found|interop_equal(key,token)))
}
async fn canonical_booking_feed_ready(env:&Env,db:&D1Database)->bool{
    if !env.var("BOOKING_EVENT_CANONICAL_ENABLED").ok().is_some_and(|v|v.to_string()=="true")||booking_event_keys(env).is_none(){return false;}
    let old=db.prepare("SELECT COALESCE(MAX(sequence),0) AS cursor FROM booking_event_outbox").first::<EventCursor>(None).await;
    let current=db.prepare("SELECT COALESCE(MAX(sequence),0) AS cursor FROM canonical_booking_event_outbox").first::<EventCursor>(None).await;
    matches!(old,Ok(Some(r)) if r.cursor<1_000_000_000_000)&&matches!(current,Ok(Some(r)) if r.cursor<=9_007_199_254_740_991-1_000_000_000_000)
}
fn booking_event_peer(req:&Request,env:&Env)->Option<String>{
 if !booking_event_authorized(req,env){return None;}
 let header=req.headers().get("Authorization").ok()??;
 let token=header.strip_prefix("Bearer ")?;
 if itinerary_event_reader(req,env,token){return Some("itinerary".to_owned());}
 let raw=env.secret("BOOKING_EVENT_FEED_KEYS").ok()?.to_string();
 raw.split(',').filter_map(|v|v.trim().split_once(':')).find(|(_,v)|interop_equal(token,v.trim())).map(|(peer,_)|peer.to_owned())
}
#[derive(Deserialize)]
struct RentalEventRow{
    sequence:i64,event_type:String,resource_id:String,visit_date:String,end_date:Option<String>,quantity:i64,status:String,
    previous_date:Option<String>,previous_status:Option<String>,payment_state:Option<String>,occurred_at:String,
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
    const CANONICAL_BASE:i64=1_000_000_000_000;
    let canonical=env.var("BOOKING_EVENT_CANONICAL_ENABLED").ok().is_some_and(|v|v.to_string()=="true");
    if !canonical&&after>=CANONICAL_BASE{return error(503,"INTEROP_NOT_CONFIGURED","Canonical feed is disabled.");}
    let rows=if canonical{
        let old=db.prepare("SELECT COALESCE(MAX(sequence),0) AS cursor FROM booking_event_outbox").first::<EventCursor>(None).await?;
        if old.is_some_and(|r|r.cursor>=CANONICAL_BASE){return error(503,"INTEROP_NOT_CONFIGURED","Legacy cursor band exhausted.");}
        let result=db.prepare("SELECT * FROM canonical_booking_event_outbox WHERE sequence>?1 ORDER BY sequence LIMIT ?2")
          .bind(&[d1num((after-CANONICAL_BASE).max(0)),d1num(limit+1)])?.all().await;
        let Ok(result)=result else{return error(503,"INTEROP_NOT_CONFIGURED","Canonical event journal unavailable.");};
        result.results::<RentalEventRow>()?
    }else{db.prepare("SELECT * FROM booking_event_outbox WHERE sequence>?1 ORDER BY sequence LIMIT ?2")
        .bind(&[d1num(after),d1num(limit+1)])?.all().await?.results::<RentalEventRow>()?};
    if canonical&&rows.iter().any(|r|r.sequence>9_007_199_254_740_991-CANONICAL_BASE){return error(503,"INTEROP_NOT_CONFIGURED","Canonical cursor exhausted.");}
    let events:Vec<Value>=rows.iter().take(limit as usize).map(|r|{let sequence=r.sequence+if canonical{CANONICAL_BASE}else{0};let mut event=json!({
        "eventId":format!("transport:{}",sequence),"sequence":sequence,"provider":"transport","type":r.event_type,
        "resourceId":r.resource_id,"visitDate":r.visit_date,"endDate":r.end_date,"quantity":r.quantity,"status":r.status,
        "previousDate":r.previous_date,"previousStatus":r.previous_status,"paymentState":r.payment_state,"occurredAt":r.occurred_at
    });if canonical{event["schemaVersion"]=json!("1");}event}).collect();
    let next=events.last().and_then(|r|r["sequence"].as_i64()).unwrap_or(after);
    Response::from_json(&json!({"events":events,"nextCursor":next,"hasMore":rows.len()>limit as usize}))
}

fn event_peer_origin(scope:&str,peer:&str)->Option<&'static str>{
    match (scope,peer){
        ("staging","hotel")=>Some("https://jogjastay-interop-02.jogjawisata.workers.dev"),
        ("staging","wisata")=>Some("https://jogjawisata-interop-staging.vercel.app"),
        ("production","hotel")=>Some("https://jogjastay-hotel-service.jogjawisata.workers.dev"),
        ("production","wisata")=>Some("https://jogjawisata-service.vercel.app"),
        _=>None
    }
}
// Isolated loopback only; never remap a staging or production peer.
fn selected_event_peer_origin(scope:&str,peer:&str,fixture_enabled:bool,request_host:&str)->Option<&'static str>{
    if scope=="local_fixture" {
        if !fixture_enabled || request_host!="127.0.0.1" {return None;}
        return match peer {
            "hotel"=>Some("http://127.0.0.1:8790"),
            "wisata"=>Some("http://127.0.0.1:8791"),
            _=>None
        };
    }
    event_peer_origin(scope,peer)
}
fn valid_event_state(s:&str)->bool{
    matches!(s,"recorded"|"contacted"|"confirmed"|"checked_in"|"checked_out"|"cancelled"|"unpaid"|"paid"|"refunded"|"pending"|"PENDING"|"PAID"|"CANCELLED"|"EXPIRED"|"REFUNDED"|"RESCHEDULE_PENDING"|"PENDING_RESCHEDULE"|"RESCHEDULED")
}
fn clean_booking_event(e:&Value,peer:&str,after:i64)->Option<Value>{
    let seq=e["sequence"].as_i64()?;
    if seq<=after||seq>9_007_199_254_740_991||e["provider"].as_str()!=Some(peer)||e["eventId"].as_str()?!=format!("{peer}:{seq}"){return None;}
    let versioned=e.get("schemaVersion").is_some();
    if versioned&&e["schemaVersion"].as_str()!=Some("1"){return None;}
    let kind=e["type"].as_str()?;
    if !matches!(kind,"booking.created"|"booking.changed"){return None;}
    let resource=e["resourceId"].as_str()?;
    let quantity=e["quantity"].as_i64()?;
    if resource.is_empty()||resource.len()>128||!resource.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b':'))||!(1..=if versioned{9_007_199_254_740_991}else{10000}).contains(&quantity){return None;}
    let mut clean=json!({"eventId":format!("{peer}:{seq}"),"sequence":seq,"provider":peer,"type":kind,"resourceId":resource,"quantity":quantity});
    if versioned{clean["schemaVersion"]=json!("1");}
    for key in ["visitDate","endDate","previousDate"]{
        if e[key].is_null()&&key!="visitDate"{continue;}
        let value=e[key].as_str()?;
        if parsed_day(value).is_none(){return None;}
        clean[key]=json!(value);
    }
    for key in ["status","previousStatus","paymentState"]{
        if e[key].is_null()&&key!="status"{continue;}
        let value=e[key].as_str()?;
        let valid=if versioned{if key=="paymentState"{matches!(value,"unpaid"|"paid"|"failed"|"refunded"|"partially_refunded"|"not_applicable")}else{matches!(value,"awaiting_payment"|"reserved"|"released"|"expired"|"cancelled")}}else{valid_event_state(value)};
        if !valid{return None;}
        clean[key]=json!(value);
    }
    let stamp=e["occurredAt"].as_str()?;
    if stamp.len()!=24||!stamp.is_ascii()||parsed_day(&stamp[..10]).is_none()||&stamp[10..11]!="T"||&stamp[13..14]!=":"||&stamp[16..17]!=":"||&stamp[19..20]!="."||&stamp[23..]!="Z"{return None;}
    for (start,end,max) in [(11,13,23),(14,16,59),(17,19,59),(20,23,999)]{
        let digits=&stamp[start..end];
        if !digits.bytes().all(|b|b.is_ascii_digit())||digits.parse::<u16>().ok()?>max{return None;}
    }
    clean["occurredAt"]=json!(stamp);
    Some(clean)
}
fn clean_catalog_event(e:&Value,peer:&str,after:i64)->Option<Value>{
    let seq=e["sequence"].as_i64()?;
    if seq<=after||seq>9_007_199_254_740_991||e["provider"].as_str()!=Some(peer)||e["eventId"].as_str()?!=format!("{peer}:catalog:{seq}"){return None;}
    let kind=e["type"].as_str()?;
    if !matches!(kind,"catalog.created"|"catalog.changed"|"catalog.deleted"){return None;}
    let resource=e["resourceId"].as_str()?;
    if resource.is_empty()||resource.len()>128||!resource.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.'|b':')){return None;}
    let price=e["priceChanged"].as_bool()?;let capacity=e["capacityChanged"].as_bool()?;
    let stamp=e["occurredAt"].as_str()?;
    if stamp.len()!=24||!stamp.is_ascii()||parsed_day(&stamp[..10]).is_none()||&stamp[10..11]!="T"||&stamp[13..14]!=":"||&stamp[16..17]!=":"||&stamp[19..20]!="."||&stamp[23..]!="Z"{return None;}
    for (start,end,max) in [(11,13,23),(14,16,59),(17,19,59),(20,23,999)]{
        let digits=&stamp[start..end];
        if !digits.bytes().all(|b|b.is_ascii_digit())||digits.parse::<u16>().ok()?>max{return None;}
    }
    Some(json!({"eventId":format!("{peer}:catalog:{seq}"),"sequence":seq,"provider":peer,"type":kind,"resourceId":resource,"priceChanged":price,"capacityChanged":capacity,"occurredAt":stamp}))
}
fn clean_booking_page(page:&Value,peer:&str,after:i64)->Option<(Vec<Value>,i64,bool)>{
    clean_event_page(page,peer,after,false)
}
fn clean_event_page(page:&Value,peer:&str,after:i64,catalog:bool)->Option<(Vec<Value>,i64,bool)>{
    let events=page["events"].as_array()?;
    let more=page["hasMore"].as_bool()?;
    if events.len()>50||(more&&events.is_empty()){return None;}
    let mut cursor=after;let mut cleaned=Vec::new();
    for e in events{let event=if catalog{clean_catalog_event(e,peer,cursor)?}else{clean_booking_event(e,peer,cursor)?};cursor=event["sequence"].as_i64()?;cleaned.push(event);}
    if page["nextCursor"].as_i64()?!=cursor{return None;}
    Some((cleaned,cursor,more))
}
#[derive(Deserialize)]
struct EventCursor { cursor:i64 }
#[derive(Deserialize)]
struct InboxPayload { payload:String }
async fn pull_peer_events(env:&Env,db:&D1Database,scope:&str,peer:&str,request_host:&str,catalog:bool)->Result<Value>{
    if catalog && !env.var("CATALOG_EVENT_SYNC_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){return Ok(json!({"status":"disabled"}));}
    let table=if catalog{"catalog_event_inbox"}else{"booking_event_inbox"};
    let stream=if catalog{"catalog-events"}else{"booking-events"};
    let fixture_enabled=env.var("INTEROP_LOCAL_FIXTURE_ONLY").ok().is_some_and(|v|v.to_string()=="true");
    let Some(origin)=selected_event_peer_origin(scope,peer,fixture_enabled,request_host) else{return Ok(json!({"status":"disabled"}));};
    let Ok(secret)=env.secret(&format!("BOOKING_EVENT_{}_TOKEN",peer.to_ascii_uppercase())) else{return Ok(json!({"status":"disabled"}));};
    let token=secret.to_string();
    if !(32..=256).contains(&token.len())||token.bytes().any(|b|b.is_ascii_whitespace()||b.is_ascii_control()){return Ok(json!({"status":"disabled"}));}
    if scope=="local_fixture" && !token.starts_with("local-event-fixture-"){return Ok(json!({"status":"disabled"}));}
    let cursor=db.prepare(&format!("SELECT COALESCE(MAX(sequence),0) AS cursor FROM {table} WHERE scope=?1 AND provider=?2"))
        .bind(&[d1val(scope),d1val(peer)])?.first::<EventCursor>(None).await?.map(|r|r.cursor).unwrap_or(0);
    let headers=Headers::new();
    headers.set("Authorization",&format!("Bearer {token}"))?;
    headers.set("Accept","application/json")?;
    let mut init=RequestInit::new();
    init.with_method(Method::Get).with_headers(headers).with_redirect(RequestRedirect::Manual);
    let request=Request::new_with_init(&format!("{origin}/api/v1/interop/{stream}?limit=50&after={cursor}"),&init)?;
    let log_start=interop_now();
    let mut response=Fetch::Request(request).send().await?;
    if !catalog{log_outbound(env,peer,Some("BOOKING_EVENTS"),Some(response.status_code()),log_start,&Value::Null,&Value::Null,None,None).await;}
    if response.status_code()!=200{return Ok(json!({"status":"unavailable"}));}
    if response.headers().get("Content-Length")?.and_then(|s|s.parse::<usize>().ok()).is_some_and(|s|s>128000){return Ok(json!({"status":"unavailable"}));}
    let bytes=response.bytes().await?;
    if bytes.len()>128000{return Ok(json!({"status":"unavailable"}));}
    let Ok(page)=serde_json::from_slice::<Value>(&bytes) else{return Ok(json!({"status":"unavailable"}));};
    let Some((events,next,more))=clean_event_page(&page,peer,cursor,catalog) else{return Ok(json!({"status":"unavailable"}));};
    let mut statements=Vec::new();
    for e in &events{
        let seq=e["sequence"].as_i64().unwrap_or_default();
        // A conflicting concurrent replay violates the NOT NULL constraint and rolls back the page.
        let payload=e.to_string();
        statements.push(db.prepare(&format!("INSERT INTO {table}(scope,provider,sequence,payload) VALUES(?1,?2,?3,?4) ON CONFLICT(scope,provider,sequence) DO NOTHING RETURNING sequence"))
            .bind(&[d1val(scope),d1val(peer),d1num(seq),d1val(&payload)])?);
        statements.push(db.prepare(&format!("UPDATE {table} SET payload=CASE WHEN payload=?4 THEN payload ELSE NULL END WHERE scope=?1 AND provider=?2 AND sequence=?3"))
            .bind(&[d1val(scope),d1val(peer),d1num(seq),d1val(&payload)])?);
    }
    let results=if statements.is_empty(){vec![]}else{db.batch(statements).await?};
    if !catalog&&log_enabled(env){
        for (index,e) in events.iter().enumerate(){
            let data=json!({"reservationState":e["status"],"paymentState":e["paymentState"],"quantity":e["quantity"],"schemaVersion":e["schemaVersion"]});
            let action=results.get(index*2).and_then(|r|r.results::<Value>().ok()).map(|r|if r.is_empty(){"duplicate_ignored"}else{"stored"});
            let _=log_record(db,peer,true,"EVENT_PROCESS",None,log_start,&Value::Null,&data,None,None,false,e["eventId"].as_str(),action).await;
        }
    }
    Ok(json!({"status":"ok","received":events.len(),"nextCursor":next,"hasMore":more}))
}
async fn staff_booking_events(req:Request,env:Env,sync:bool,catalog:bool)->Result<Response>{
    let Some(token)=staff_token(&req)? else{return error(401,"UNAUTHORIZED","Staff required");};
    let db=env.d1("DB")?;
    if staff_authorized(&db,&token).await?.is_none(){return error(401,"UNAUTHORIZED","Staff required");}
    let scope=env.var("BOOKING_EVENT_SCOPE").ok().map(|v|v.to_string()).unwrap_or_default();
    if sync{
        if req.headers().get("Origin")?.unwrap_or_default()!=req.url()?.origin().ascii_serialization(){return error(403,"INVALID_ORIGIN","Same origin required");}
        let url=req.url()?;
        let host=url.host_str().unwrap_or_default();
        let mut peers=json!({});
        for peer in ["hotel","wisata"]{
            peers[peer]=pull_peer_events(&env,&db,&scope,peer,host,catalog).await.unwrap_or_else(|_|json!({"status":"unavailable"}));
        }
        return Response::from_json(&json!({"peers":peers}));
    }
    let table=if catalog{"catalog_event_inbox"}else{"booking_event_inbox"};
    let rows=db.prepare(&format!("SELECT payload FROM {table} WHERE scope=?1 ORDER BY received_at DESC,provider,sequence DESC LIMIT 100"))
        .bind(&[d1val(&scope)])?.all().await?.results::<InboxPayload>()?;
    let events:Vec<Value>=rows.into_iter().filter_map(|r|serde_json::from_str(&r.payload).ok()).collect();
    Response::from_json(&json!({"events":events}))
}
#[cfg(test)]
mod booking_event_tests{
    use super::*;
    #[test]
    fn dedicated_itinerary_reader_scope_and_collision(){
        let host="jogjatrans-interop-02.jogjawisata.workers.dev";
        let allowed=|scope,canonical,scheme,host,method,path,now|itinerary_event_scope(scope,canonical,scheme,host,method,path,"1796184000","1796187600",now);
        let path="/api/v1/interop/booking-events";
        assert!(allowed("staging",true,"https",host,"GET",path,1796184000));
        assert!(!allowed("staging",true,"https",host,"GET",path,1796187600));
        assert!(!allowed("staging",true,"https",host,"GET",path,1796183999));
        assert!(!allowed("production",true,"https",host,"GET",path,1796184000));
        assert!(!allowed("staging",false,"https",host,"GET",path,1796184000));
        assert!(!allowed("staging",true,"http",host,"GET",path,1796184000));
        assert!(!allowed("staging",true,"https","other.example","GET",path,1796184000));
        assert!(!allowed("staging",true,"https",host,"POST",path,1796184000));
        assert!(!allowed("staging",true,"https",host,"GET","/api/v1/interop/catalog-events",1796184000));
        let a="a".repeat(64);let b="b".repeat(64);let c="c".repeat(64);
        let mut keys=vec![("hotel".to_owned(),a.clone()),("wisata".to_owned(),b.clone())];
        assert!(itinerary_event_token_valid(&c,&c,&keys));
        assert!(!itinerary_event_token_valid(&a,&a,&keys));
        assert!(!itinerary_event_token_valid(&c,&b,&keys));
        keys.push(("itinerary".to_owned(),b.clone()));
        assert!(!itinerary_event_token_valid(&c,&c,&keys));
    }

    #[test]
    fn canonical_event_schema_validates_separate_states(){
        let e=json!({"eventId":"hotel:1","sequence":1,"provider":"hotel","type":"booking.changed","schemaVersion":"1","resourceId":"R1","visitDate":"2027-01-01","quantity":1,"status":"cancelled","previousStatus":"reserved","paymentState":"partially_refunded","occurredAt":"2026-11-29T06:00:00.000Z","private":"discard"});
        let clean=clean_booking_event(&e,"hotel",0).unwrap();
        assert_eq!(clean["schemaVersion"],"1");assert_eq!(clean["paymentState"],"partially_refunded");assert!(clean.get("private").is_none());
        for (key,value) in [("schemaVersion","2"),("status","confirmed"),("paymentState","reserved")]{
            let mut invalid=e.clone();invalid[key]=json!(value);
            assert!(clean_booking_event(&invalid,"hotel",0).is_none());
        }
    }
    #[test]
    fn catalogue_page_has_separate_identity_and_strict_flags(){
        let e=json!({"eventId":"hotel:catalog:1","sequence":1,"provider":"hotel","type":"catalog.changed","resourceId":"R1","priceChanged":true,"capacityChanged":false,"occurredAt":"2026-11-29T06:00:00.000Z","private":"discard"});
        let page=json!({"events":[e.clone()],"nextCursor":1,"hasMore":false});
        let (events,next,_)=clean_event_page(&page,"hotel",0,true).unwrap();
        assert_eq!(next,1);assert!(events[0].get("private").is_none());
        assert!(clean_booking_page(&page,"hotel",0).is_none());
        assert!(clean_event_page(&page,"wisata",0,true).is_none());
        assert!(clean_event_page(&page,"hotel",1,true).is_none());
        let mut invalid=e.clone();invalid["priceChanged"]=json!(1);
        assert!(clean_catalog_event(&invalid,"hotel",0).is_none());
        invalid=e;invalid["occurredAt"]=json!("2026-11-29T25:00:00.000Z");
        assert!(clean_catalog_event(&invalid,"hotel",0).is_none());
    }
    #[test]
    fn fixture_event_origins_are_explicit_and_loopback_only(){
        assert_eq!(selected_event_peer_origin("local_fixture","hotel",true,"127.0.0.1"),Some("http://127.0.0.1:8790"));
        assert_eq!(selected_event_peer_origin("local_fixture","wisata",true,"127.0.0.1"),Some("http://127.0.0.1:8791"));
        assert!(selected_event_peer_origin("local_fixture","hotel",false,"127.0.0.1").is_none());
        assert!(selected_event_peer_origin("local_fixture","hotel",true,"example.com").is_none());
        assert!(selected_event_peer_origin("local_fixture","other",true,"127.0.0.1").is_none());
        assert_eq!(selected_event_peer_origin("staging","hotel",true,"127.0.0.1"),event_peer_origin("staging","hotel"));
        assert_eq!(selected_event_peer_origin("production","wisata",true,"127.0.0.1"),event_peer_origin("production","wisata"));
    }
    #[test]
    fn clean_peer_page_rejects_wrong_identity_or_replay_and_discards_pii(){
        let e=json!({"eventId":"hotel:1","sequence":1,"provider":"hotel","type":"booking.created","resourceId":"R1","visitDate":"2027-01-01","endDate":"2027-01-03","quantity":1,"status":"confirmed","occurredAt":"2026-11-29T06:00:00.000Z","guestName":"PRIVATE"});
        let page=json!({"events":[e],"nextCursor":1,"hasMore":false});
        let (events,cursor,_)=clean_booking_page(&page,"hotel",0).unwrap();
        assert_eq!(cursor,1);assert!(events[0].get("guestName").is_none());
        assert!(clean_booking_page(&page,"wisata",0).is_none());
        assert!(clean_booking_page(&page,"hotel",1).is_none());
        assert_eq!(event_peer_origin("staging","hotel"),Some("https://jogjastay-interop-02.jogjawisata.workers.dev"));
        assert!(event_peer_origin("","hotel").is_none());
    }
}

#[derive(Deserialize)]
struct CatalogEventRow {
    sequence:i64,event_type:String,resource_id:String,price_changed:i64,capacity_changed:i64,occurred_at:String,
}
async fn rental_catalog_events(req:Request,env:Env)->Result<Response>{
    if !booking_event_authorized(&req,&env){return error(401,"UNAUTHORIZED","Booking event credential required");}
    let url=req.url()?;
    let mut after=0i64;let mut limit=50i64;
    for (k,v) in url.query_pairs(){
        let (target,maxlen)=match k.as_ref(){"after"=>(&mut after,16),"limit"=>(&mut limit,3),_=>continue};
        if v.is_empty()||v.len()>maxlen||!v.bytes().all(|b|b.is_ascii_digit()){return error(400,"INVALID_CURSOR","Invalid event cursor or page size");}
        let Ok(number)=v.parse::<i64>() else{return error(400,"INVALID_CURSOR","Invalid event cursor or page size");};
        *target=number;
    }
    if !(0..=9_007_199_254_740_991).contains(&after)||!(1..=100).contains(&limit){return error(400,"INVALID_CURSOR","Invalid event cursor or page size");}
    let db=env.d1("DB")?;
    let rows=db.prepare("SELECT * FROM catalog_event_outbox WHERE sequence>?1 ORDER BY sequence LIMIT ?2")
        .bind(&[d1num(after),d1num(limit+1)])?.all().await?.results::<CatalogEventRow>()?;
    let events:Vec<Value>=rows.iter().take(limit as usize).map(|r|json!({
        "eventId":format!("transport:catalog:{}",r.sequence),"sequence":r.sequence,"provider":"transport",
        "type":r.event_type,"resourceId":r.resource_id,"priceChanged":r.price_changed!=0,
        "capacityChanged":r.capacity_changed!=0,"occurredAt":r.occurred_at
    })).collect();
    let next=rows.iter().take(limit as usize).last().map(|r|r.sequence).unwrap_or(after);
    let mut response=Response::from_json(&json!({"events":events,"nextCursor":next,"hasMore":rows.len()>limit as usize}))?;
    response.headers_mut().set("Cache-Control","no-store")?;
    Ok(response)
}

fn catalogue_revision_enabled(env:&Env)->bool{
    env.var("CATALOG_EVENT_SYNC_ENABLED").ok().is_some_and(|v|v.to_string()=="true")
}
async fn catalogue_revision_view(env:&Env,db:&D1Database,host:&str)->Result<Response>{
    let scope=env.var("BOOKING_EVENT_SCOPE").ok().map(|v|v.to_string()).unwrap_or_default();
    let fixture=env.var("INTEROP_LOCAL_FIXTURE_ONLY").ok().is_some_and(|v|v.to_string()=="true");
    let enabled=catalogue_revision_enabled(env)&&selected_event_peer_origin(&scope,"hotel",fixture,host).is_some();
    let mut revisions=json!({"hotel":0,"wisata":0});
    if enabled{
        for peer in ["hotel","wisata"]{
            let row=db.prepare("SELECT COALESCE(MAX(sequence),0) AS cursor FROM catalog_event_inbox WHERE scope=?1 AND provider=?2")
                .bind(&[d1val(&scope),d1val(peer)])?.first::<EventCursor>(None).await?;
            revisions[peer]=json!(row.map(|r|r.cursor).unwrap_or(0));
        }
    }
    let mut value=json!({"enabled":enabled,"revisions":revisions});
    let sync=booking_sync_view(env,db).await;
    if sync.as_object().is_some_and(|o|!o.is_empty()){value["sync"]=sync;}
    let mut response=Response::from_json(&value)?;
    response.headers_mut().set("Cache-Control","no-store")?;
    Ok(response)
}

fn event_sync_delay(failures:i64)->i64{(120000i64*2i64.pow(failures.clamp(0,3) as u32)).min(900000)}
#[derive(Deserialize)]
struct EventSyncClaim{failures:i64}
async fn scheduled_booking_events(env:&Env)->Result<()>{
    if !env.var("BOOKING_EVENT_SYNC_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){return Ok(());}
    let scope=env.var("BOOKING_EVENT_SCOPE").ok().map(|v|v.to_string()).unwrap_or_default();
    if !matches!(scope.as_str(),"staging"|"production"){return Ok(());}
    let db=env.d1("DB")?;
    for peer in ["hotel","wisata"]{
        let Ok(secret)=env.secret(&format!("BOOKING_EVENT_{}_TOKEN",peer.to_ascii_uppercase())) else{continue;};
        let token=secret.to_string();
        if !(32..=256).contains(&token.len())||token.bytes().any(|b|b.is_ascii_whitespace()||b.is_ascii_control()){continue;}
        let at=interop_now();let lease=Uuid::new_v4().to_string();
        let claim=db.prepare("INSERT INTO booking_event_sync_state(scope,provider,lease_id,last_attempt_ms,next_attempt_ms)
          VALUES(?1,?2,?3,?4,?5) ON CONFLICT(scope,provider) DO UPDATE SET lease_id=excluded.lease_id,last_attempt_ms=excluded.last_attempt_ms,next_attempt_ms=excluded.next_attempt_ms
          WHERE booking_event_sync_state.next_attempt_ms<=?4 RETURNING failures")
          .bind(&[d1val(&scope),d1val(peer),d1val(&lease),d1num(at),d1num(at+120000)])?.first::<EventSyncClaim>(None).await?;
        let Some(claim)=claim else{continue;};
        let result=pull_peer_events(env,&db,&scope,peer,"",false).await.unwrap_or_else(|_|json!({"status":"unavailable"}));
        let ok=result["status"].as_str()==Some("ok");
        let failures=if ok{0}else{(claim.failures+1).min(30)};
        let state=if ok{if result["hasMore"].as_bool()==Some(true){"lagging"}else{"current"}}else{"failed"};
        let finished=interop_now();
        db.prepare("UPDATE booking_event_sync_state SET failures=?1,next_attempt_ms=?2,lease_id=NULL,
          last_success_ms=CASE WHEN ?3=1 THEN ?4 ELSE last_success_ms END,sync_state=?5
          WHERE scope=?6 AND provider=?7 AND lease_id=?8")
          .bind(&[d1num(failures),d1num(if ok{(at/120000+1)*120000}else{finished+event_sync_delay(failures)}),d1num(if ok{1}else{0}),d1num(finished),d1val(state),d1val(&scope),d1val(peer),d1val(&lease)])?.run().await?;
    }
    Ok(())
}
#[cfg(test)]
#[test]
fn event_sync_delay_capped(){
    assert_eq!(event_sync_delay(0),120000);
    assert_eq!(event_sync_delay(1),240000);
    assert_eq!(event_sync_delay(2),480000);
    assert_eq!(event_sync_delay(3),900000);
    assert_eq!(event_sync_delay(30),900000);
}

async fn booking_sync_view(env:&Env,db:&D1Database)->Value{
 let scope=env.var("BOOKING_EVENT_SCOPE").ok().map(|v|v.to_string()).unwrap_or_default();
 if !matches!(scope.as_str(),"staging"|"production")||!env.var("BOOKING_EVENT_SYNC_ENABLED").ok().is_some_and(|v|v.to_string()=="true"){return json!({});}
 let Ok(stmt)=db.prepare("SELECT provider,sync_state,last_attempt_ms,last_success_ms,next_attempt_ms FROM booking_event_sync_state WHERE scope=?1").bind(&[d1val(&scope)])else{return json!({});};
 let Ok(result)=stmt.all().await else{return json!({});};
 let Ok(rows)=result.results::<Value>()else{return json!({});};
 let mut out=json!({});
 for row in rows{
  let Some(peer)=row["provider"].as_str()else{continue;};
  let state=if row["sync_state"]=="current"&&interop_now()-row["last_success_ms"].as_i64().unwrap_or(0)>240000{"lagging"}else{row["sync_state"].as_str().unwrap_or("lagging")};
  out[peer]=json!({"syncState":state,"lastAttemptMs":row["last_attempt_ms"],"lastSuccessMs":row["last_success_ms"],"nextAttemptMs":row["next_attempt_ms"]});
 }out
}
