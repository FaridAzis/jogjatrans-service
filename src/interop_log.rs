// Local canonical diagnostic journal. No raw payloads, credentials or contact data.
const LOG_FIELDS:[&str;19]=["log_id","correlation_id","trace_id","event_id","transaction_id","request_id","source","target","direction","operation","contract_version","http_status","business_status","latency_ms","retry_count","error_code","before_json","after_json","receiver_action"];
const LOG_STATES:[(&str,&[&str]);7]=[
 ("orderStatus",&["draft","awaiting_payment","paid","partially_fulfilled","cancelled","pending_confirmation"]),
 ("reservationState",&["awaiting_payment","reserved","released","expired","cancelled"]),
 ("paymentState",&["unpaid","paid","failed","refunded","partially_refunded","not_applicable"]),
 ("settlementState",&["allocated","reversed"]),("cancellationState",&["none","requested","done","rejected"]),
 ("refundState",&["none","pending","done"]),("syncState",&["current","lagging","failed"])];
fn log_enabled(env:&Env)->bool{env.var("INTEROP_LOG_ENABLED").ok().is_some_and(|v|v.to_string()=="true")}
fn log_corr(v:&str)->bool{(8..=56).contains(&v.len())&&["STY-","TRN-","WIS-","TRP-"].iter().any(|p|v.starts_with(p))&&v.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')}
fn log_line_corr(v:&str)->Option<&str>{let (c,l)=v.rsplit_once("-L")?;if log_corr(c)&&matches!(l,"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9"){Some(c)}else{None}}
fn log_trace_valid(v:&str)->bool{v.len()==32&&v.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))&&v.bytes().any(|b|b!=b'0')}
fn log_parse_trace(v:&str)->Option<&str>{
 let p:Vec<_>=v.split('-').collect();
 if p.len()!=4||p[0]!="00"||!log_trace_valid(p[1])||p[2].len()!=16||p[3].len()!=2||!p[2].bytes().chain(p[3].bytes()).all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))||!p[2].bytes().any(|b|b!=b'0'){None}else{Some(p[1])}
}
fn log_operation(path:&str,method:&str)->Option<&'static str>{
 let p=path.trim_start_matches('/');match p{"capabilities"=>Some("CAPABILITIES"),"offers"=>Some("OFFERS"),"booking-events"=>Some("BOOKING_EVENTS"),"holds" if method=="POST"=>Some("HOLD"),_=>{
 let parts:Vec<_>=p.split('/').collect();if parts.first()!=Some(&"holds")||parts.get(1).is_none_or(|v|v.is_empty()||!v.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_')){return None;}
 match parts.as_slice(){[_,_]=>Some("GET_HOLD"),[_,_,"confirm"]=>Some("CONFIRM"),[_,_,"release"]=>Some("RELEASE"),[_,_,"cancel"]=>Some("CANCEL"),_=>None}
 }}
}
fn log_summary(v:&Value)->Value{
 let mut out=serde_json::Map::new();
 for (k,allowed) in LOG_STATES{if v[k].as_str().is_some_and(|s|allowed.contains(&s)){out.insert(k.into(),v[k].clone());}}
 for k in ["quantity","totalPrice","refundAmount","remaining"]{if v[k].as_u64().is_some_and(|n|n<=9007199254740991){out.insert(k.into(),v[k].clone());}}
 if out.is_empty(){Value::Null}else{Value::Object(out)}
}
fn log_opaque(v:Option<&str>)->Option<String>{v.filter(|v|!v.is_empty()&&v.len()<=2048).map(|v|staff_digest(v)[..32].to_owned())}
fn log_cutoff()->String{interop_iso(interop_now()-90*86400000)}
fn log_opt(v:Option<&str>)->JsValue{v.map(d1val).unwrap_or(JsValue::NULL)}
async fn log_prune(db:&D1Database)->Result<()>{
 db.prepare("DELETE FROM interop_log WHERE created_at<?1").bind(&[d1val(&log_cutoff())])?.run().await?;Ok(())
}
async fn log_record(db:&D1Database,peer:&str,inbound:bool,op:&str,status:Option<u16>,start:i64,before:&Value,data:&Value,correlation:Option<&str>,trace:Option<&str>,replaced:bool,event:Option<&str>,action:Option<&str>)->Result<()>{
 if !matches!(peer,"hotel"|"wisata"|"itinerary"){return Ok(());}
 let a=log_summary(data);let b=log_summary(before);let prefix=match peer{"hotel"=>"STY-","wisata"=>"WIS-",_=>"TRP-"};
 let corr=if inbound{if status.is_some_and(|s|(200..300).contains(&s)){data["externalRef"].as_str().and_then(log_line_corr).filter(|s|s.starts_with(prefix))}else{None}}else{correlation.filter(|v|log_corr(v))};
 let error=data["code"].as_str().filter(|v|matches!(*v,"NOT_AVAILABLE"|"HOLD_EXPIRED"|"HOLD_RELEASED"|"INVALID_OFFER"|"INVALID_PAYMENT"|"PAYMENT_NOT_SUPPORTED"|"IDEMPOTENCY_CONFLICT"|"UNAUTHORIZED"|"INTEROP_NOT_CONFIGURED"|"OUTCOME_UNKNOWN"|"NOT_READY"|"CONSENT_REQUIRED"|"VALIDATION_ERROR"|"CANCEL_NOT_ALLOWED"));
 let error=error.or(if replaced{Some("TRACE_REPLACED")}else if status.is_none()&&op!="EVENT_PROCESS"{Some("OUTCOME_UNKNOWN")}else{None});
 let version=data["contract"].as_str().filter(|v|matches!(*v,"0.2.0"|"0.3.0")).unwrap_or(if op=="CANCEL"||op=="EVENT_PROCESS"&&data["schemaVersion"]=="1"{"0.3.0"}else{"0.2.0"});
 let summary=|v:&Value|if v.is_null(){JsValue::NULL}else{d1val(&v.to_string())};
 let values=vec![log_opt(corr),log_opt(trace.filter(|v|log_trace_valid(v))),log_opt(event.filter(|v|v.strip_prefix(&format!("{peer}:")).is_some_and(|s|!s.is_empty()&&s.len()<=16&&s.bytes().all(|b|b.is_ascii_digit())))),log_opt(log_opaque(data["holdId"].as_str()).as_deref()),d1val(&Uuid::new_v4().to_string()),d1val(if inbound{peer}else{"transport"}),d1val(if inbound{"transport"}else{peer}),d1val(if inbound{"inbound"}else{"outbound"}),d1val(op),d1val(version),status.map(|s|d1num(s as i64)).unwrap_or(JsValue::NULL),log_opt(a["reservationState"].as_str().or(a["paymentState"].as_str()).or(a["syncState"].as_str())),d1num((interop_now()-start).max(0)),d1num(0),log_opt(error),summary(&b),summary(&a),log_opt(action),d1val(&interop_iso(interop_now()))];
 db.batch(vec![db.prepare("INSERT INTO interop_log(correlation_id,trace_id,event_id,transaction_id,request_id,source,target,direction,operation,contract_version,http_status,business_status,latency_ms,retry_count,error_code,before_json,after_json,receiver_action,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)").bind(&values)?,db.prepare("DELETE FROM interop_log WHERE created_at<?1").bind(&[d1val(&log_cutoff())])?]).await?;
 Ok(())
}
async fn log_outbound(env:&Env,peer:&str,op:Option<&str>,status:Option<u16>,start:i64,before:&Value,data:&Value,corr:Option<&str>,trace:Option<&str>){
 if !log_enabled(env){return;}let Some(op)=op else{return;};
 if let Ok(db)=env.d1("DB"){let _=log_record(&db,peer,false,op,status,start,before,data,corr,trace,false,None,None).await;}
}
async fn log_reader(req:&Request,env:&Env,db:&D1Database)->Result<bool>{
 if let Some(t)=staff_token(req)?{if staff_authorized(db,&t).await?.is_some(){return Ok(true);}}
 let Some(header)=req.headers().get("Authorization")? else{return Ok(false);};
 let Some(token)=header.strip_prefix("Bearer ") else{return Ok(false);};
 let Ok(secret)=env.secret("INTEROP_LOG_READ_TOKEN") else{return Ok(false);};let secret=secret.to_string();
 if secret.len()<32||secret.bytes().any(|b|b.is_ascii_whitespace()||b.is_ascii_control())||!interop_equal(token,&secret){return Ok(false);}
 for key in ["INTEROP_PARTNER_HOTEL_TOKEN","INTEROP_PARTNER_WISATA_TOKEN","INTEROP_STAGING_WISATA_PARTNER_TOKEN","INTEROP_PARTNER_ITINERARY_TOKEN","INTEROP_CHECKER_A_TOKEN","INTEROP_CHECKER_B_TOKEN","HOTEL_INTEROP_TOKEN","WISATA_INTEROP_TOKEN","BOOKING_EVENT_HOTEL_TOKEN","BOOKING_EVENT_WISATA_TOKEN","BOOKING_EVENT_ITINERARY_TOKEN"]{
  if env.secret(key).is_ok_and(|v|interop_equal(&secret,&v.to_string())){return Ok(false);}
 }
 if let Ok(raw)=env.secret("BOOKING_EVENT_FEED_KEYS"){if raw.to_string().split(',').filter_map(|v|v.split_once(':')).any(|(_,v)|interop_equal(&secret,v.trim())){return Ok(false);}}
 Ok(true)
}
fn log_csv(rows:&[Value])->String{
 let mut fields=LOG_FIELDS.to_vec();fields.push("created_at");
 let cell=|v:&Value|{let mut s=if v.is_null(){String::new()}else if let Some(s)=v.as_str(){s.to_owned()}else{v.to_string()};
 if s.starts_with(['=','+','-','@','\t','\r','\n']){s.insert(0,'\'');}format!("\"{}\"",s.replace('"',"\"\""))};
 let mut out=fields.join(",")+"\r\n";
 for row in rows{out+=&fields.iter().map(|k|cell(&row[*k])).collect::<Vec<_>>().join(",");out+="\r\n";}out
}
async fn log_page_response(req:Request,env:Env)->Result<Response>{
 let db=env.d1("DB")?;
 if !log_reader(&req,&env,&db).await?{return error(401,"UNAUTHORIZED","Staff or log reader required.");}
 let url=req.url()?;let mut corr=None;let mut after=0i64;let mut limit=1000i64;
 for (k,v) in url.query_pairs(){match k.as_ref(){
 "correlationId" if log_corr(&v)=>corr=Some(v.to_string()),
 "after" if v.len()==20&&v.bytes().all(|b|b.is_ascii_digit())=>{let Ok(n)=v.parse::<i64>()else{return error(400,"INVALID_CURSOR","Invalid log cursor.");};if n>9007199254740991{return error(400,"INVALID_CURSOR","Invalid log cursor.");}after=n;},
 "limit" if v.len()<=4&&v.bytes().all(|b|b.is_ascii_digit())=>{limit=v.parse().unwrap_or(0);if !(1..=1000).contains(&limit){return error(400,"INVALID_FILTER","Invalid page size.");}},
 _=>return error(400,"INVALID_FILTER","Invalid log filter.")
 }}
 let result=db.prepare("SELECT * FROM interop_log WHERE seq>?1 AND created_at>=?2 AND (?3 IS NULL OR correlation_id=?3) ORDER BY seq LIMIT ?4").bind(&[d1num(after),d1val(&log_cutoff()),log_opt(corr.as_deref()),d1num(limit+1)])?.all().await;
 let Ok(result)=result else{return error(503,"INTEROP_NOT_CONFIGURED","Log journal unavailable.");};
 let rows=result.results::<Value>()?;let more=rows.len()>limit as usize;let mut logs=Vec::new();
 for mut row in rows.into_iter().take(limit as usize){
  let seq=row["seq"].as_i64().ok_or_else(||Error::RustError("Invalid log sequence".into()))?;
  let Some(obj)=row.as_object_mut()else{continue;};obj.remove("seq");obj.insert("log_id".into(),json!(format!("{seq:020}")));
  for k in ["before_json","after_json"]{if let Some(s)=obj.get(k).and_then(Value::as_str){let parsed=serde_json::from_str::<Value>(s).unwrap_or(Value::Null);obj.insert(k.into(),parsed);}}
  logs.push(row);
 }
 let next=logs.last().and_then(|v|v["log_id"].as_str()).map(str::to_owned);
 if req.headers().get("Accept")?.is_some_and(|v|v.contains("text/csv")){
  let mut r=Response::ok(log_csv(&logs))?;r.headers_mut().set("Content-Type","text/csv; charset=utf-8")?;r.headers_mut().set("X-Next-Cursor",next.as_deref().unwrap_or(""))?;r.headers_mut().set("X-Has-More",if more{"true"}else{"false"})?;return Ok(r);
 }
 Response::from_json(&json!({"logs":logs,"nextCursor":next,"hasMore":more}))
}
#[cfg(test)]
#[test]
fn canonical_log_sanitization_and_trace(){
 let v=log_summary(&json!({"paymentState":"partially_refunded","refundAmount":50,"customer":{"name":"PRIVATE"},"token":"SECRET","reservationState":"invented"}));
 assert_eq!(v,json!({"paymentState":"partially_refunded","refundAmount":50}));
 assert!(log_parse_trace("00-11111111111111111111111111111111-2222222222222222-01").is_some());
 assert!(log_parse_trace("00-00000000000000000000000000000000-2222222222222222-01").is_none());
 assert_eq!(log_line_corr("STY-HB-TEST-L1"),Some("STY-HB-TEST"));
 let csv=log_csv(&[json!({"business_status":"=1+2","after_json":v})]);assert!(csv.contains("'=1+2"));assert!(!csv.contains("PRIVATE"));
}
