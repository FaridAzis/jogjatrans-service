//! JogjaTrans — Rust Cloudflare Workers edition.
//! Parity API dengan JogjaTrans Go MVP, penyimpanan persisten di D1.
//! Transport tarif/kapasitas simulasi akademik. Hotel/Wisata berasal dari API partner live.
use worker::*;
use wasm_bindgen::JsValue;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

const REGIONS: [&str; 5] = ["Kota Yogyakarta", "Sleman", "Bantul", "Gunungkidul", "Kulon Progo"];
const HOTEL_DEFAULT: &str = "https://jogjastay-hotel-service.jogjawisata.workers.dev";
const WISATA_DEFAULT: &str = "https://wisata-jogja-ten.vercel.app";
const MAX_BODY: usize = 64 * 1024;

#[derive(Clone, Copy)]
struct Vehicle {
    id: &'static str,
    name: &'static str,
    capacity: i64,
    quota: i64,
    base: i64,
    step: i64,
    per_person: bool,
    description: &'static str,
}
const VEHICLES: [Vehicle; 3] = [
    Vehicle {id:"SHUTTLE", name:"Shuttle Bersama",capacity:6,quota:8,base:45000,step:10000,per_person:true,description:"Tarif simulasi per orang; tempat duduk terbatas."},
    Vehicle {id:"CAR",name:"Mobil Privat",capacity:4,quota:3,base:180000,step:25000,per_person:false,description:"Tarif simulasi per kendaraan, maksimal 4 penumpang."},
    Vehicle {id:"VAN",name:"Minibus Privat",capacity:8,quota:2,base:300000,step:40000,per_person:false,description:"Tarif simulasi per kendaraan, maksimal 8 penumpang."},
];

fn region(s: &str) -> Option<&'static str> {
    let v = s.trim().to_lowercase().replace('-', " ");
    match v.trim() {
        "kota yogyakarta" => Some("Kota Yogyakarta"),
        "sleman" | "kabupaten sleman" => Some("Sleman"),
        "bantul" | "kabupaten bantul" => Some("Bantul"),
        "gunungkidul" | "kabupaten gunungkidul" | "gunung kidul" | "kabupaten gunung kidul" => Some("Gunungkidul"),
        "kulon progo" | "kulonprogo" | "kabupaten kulon progo" | "kabupaten kulonprogo" => Some("Kulon Progo"),
        _ => None,
    }
}
fn region_slug(s: &str) -> &'static str {
    match s {"Kota Yogyakarta"=>"kota-yogyakarta","Sleman"=>"kabupaten-sleman","Bantul"=>"kabupaten-bantul","Gunungkidul"=>"kabupaten-gunungkidul","Kulon Progo"=>"kabupaten-kulon-progo",_=>""}
}
fn vehicle(id: &str) -> Option<Vehicle> { VEHICLES.iter().copied().find(|v| v.id == id) }
fn route_steps(a: &str, b: &str) -> i64 {
    let ai = REGIONS.iter().position(|v| *v == a).unwrap_or(0) as i64;
    let bi = REGIONS.iter().position(|v| *v == b).unwrap_or(0) as i64;
    (ai - bi).abs()
}
fn fare(v: Vehicle, origin: &str, destination: &str, pax: i64) -> i64 {
    let sum = v.base + v.step * route_steps(origin, destination);
    if v.per_person { sum * pax } else { sum }
}
// Days since Unix epoch, Gregorian calendar (Howard Hinnant algorithm).
fn day_number(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 {1} else {0};
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = m + if m > 2 {-3} else {9};
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
fn parsed_day(s: &str) -> Option<i64> {
    let bytes = s.as_bytes();
    if bytes.len()!=10 || bytes[4]!=b'-' || bytes[7]!=b'-' || !bytes.iter().enumerate().all(|(i,b)| i==4||i==7||b.is_ascii_digit()) {return None;}
    let y=s[0..4].parse::<i64>().ok()?;
    let m=s[5..7].parse::<i64>().ok()?;
    let d=s[8..10].parse::<i64>().ok()?;
    if !(2000..=2100).contains(&y) || !(1..=12).contains(&m) {return None;}
    let leap = y%4==0 && (y%100!=0 || y%400==0);
    let days = match m {2 => if leap {29} else {28},4|6|9|11=>30,_=>31};
    if d<1||d>days{return None;}
    Some(day_number(y,m,d))
}
fn valid_date(s: &str) -> bool {
    let Some(day)=parsed_day(s) else {return false;};
    // Itinerary memakai kalender Indonesia (WIB/UTC+07).
    let today = ((js_sys::Date::now() + 7.0*3_600_000.0) / 86_400_000.0).floor() as i64;
    day >= today && day <= today + 180
}
fn q(req: &Request, name: &str) -> Option<String> {
    req.url().ok()?.query_pairs().find(|(k,_)| k == name).map(|(_,v)|v.into_owned())
}
fn error(status:u16, code:&str, msg:&str) -> Result<Response> {
    Ok(Response::from_json(&json!({"code":code,"message":msg}))?.with_status(status))
}
fn json_status(value:&Value, status:u16) -> Result<Response> { Ok(Response::from_json(value)?.with_status(status)) }
fn now_iso() -> String { js_sys::Date::new_0().to_iso_string().as_string().unwrap_or_default() }
fn gen_code() -> String { format!("TR-{}", Uuid::new_v4().simple().to_string()[..10].to_uppercase()) }
fn gen_token() -> String { Uuid::new_v4().simple().to_string() }
fn d1val(text:&str) -> JsValue { JsValue::from_str(text) }
fn d1num(num:i64) -> JsValue { JsValue::from_f64(num as f64) }

#[derive(Deserialize)]
struct Used { used: i64 }
async fn remaining(db:&D1Database,v:Vehicle,origin:&str,dest:&str,date:&str)->Result<i64>{
    let args=[d1val(v.id),d1val(origin),d1val(dest),d1val(date)];
    let used = db.prepare("SELECT COALESCE(SUM(CASE WHEN option_id='SHUTTLE' THEN passengers ELSE 1 END),0) AS used FROM bookings WHERE option_id=?1 AND origin=?2 AND destination=?3 AND travel_date=?4 AND status='recorded'")
        .bind(&args)?.first::<Used>(None).await?.map(|r|r.used).unwrap_or(0);
    Ok((v.quota-used).max(0))
}
fn option_json(v:Vehicle,orig:&str,dest:&str,date:&str,pax:i64,quota:i64)->Value{
    let available = pax<=v.capacity && if v.per_person {pax<=quota} else {quota>0};
    json!({"id":v.id,"name":v.name,"capacity":v.capacity,"price":fare(v,orig,dest,pax),"currency":"IDR","perPerson":v.per_person,"quotaAvailable":quota,"available":available,"description":v.description,"origin":orig,"destination":dest,"travelDate":date,"passengers":pax,"priceType":"SIMULATED"})
}

#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
struct BookingInput {
    option_id: String,
    origin: String,
    destination: String,
    travel_date: String,
    passengers: i64,
    customer_name: String,
}
#[derive(Deserialize)]
struct BookingRow {
    booking_id:String,
    access_token:String,
    idempotency_key:String,
    request_fingerprint:String,
    option_id:String,
    origin:String,
    destination:String,
    travel_date:String,
    passengers:i64,
    customer_name:String,
    total_price:i64,
    status:String,
    created_at:String,
}
fn booking_value(b:&BookingRow,include_token:bool)->Value {
    let mut v=json!({"bookingId":b.booking_id,"optionId":b.option_id,"origin":b.origin,"destination":b.destination,"travelDate":b.travel_date,"passengers":b.passengers,"customerName":b.customer_name,"totalPrice":b.total_price,"currency":"IDR","status":b.status,"createdAt":b.created_at,"simulation":true});
    if include_token { v["accessToken"]=json!(b.access_token); }
    v
}
async fn by_key(db:&D1Database,key:&str)->Result<Option<BookingRow>>{
    db.prepare("SELECT * FROM bookings WHERE idempotency_key = ?1 LIMIT 1").bind(&[d1val(key)])?.first::<BookingRow>(None).await
}

async fn create_booking(mut req:Request,env:Env)->Result<Response>{
    let key=req.headers().get("Idempotency-Key")?.unwrap_or_default();
    if key.len()<16||key.len()>100||!key.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'||c==b'_'){
        return error(400,"IDEMPOTENCY_REQUIRED","Idempotency-Key unik 16–100 karakter diperlukan.");
    }
    if req.headers().get("Content-Type")?.map(|v|!v.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan Content-Type: application/json.");
    }
    let body=req.bytes().await?;
    if body.len()>MAX_BODY{return error(413,"TOO_LARGE","Data pemesanan terlalu besar.");}
    let Ok(mut input)=serde_json::from_slice::<BookingInput>(&body) else {return error(400,"BAD_JSON","Data booking bukan JSON yang valid.");};
    let orig=region(&input.origin);
    let dest=region(&input.destination);
    let v=vehicle(&input.option_id);
    input.customer_name=input.customer_name.trim().to_owned();
    let Some(v)=v else {return error(400,"INVALID_BOOKING","Jenis kendaraan tidak dikenal.");};
    let (Some(orig),Some(dest))=(orig,dest) else {return error(400,"INVALID_BOOKING","Asal atau tujuan bukan wilayah DIY.");};
    if !valid_date(&input.travel_date)|| input.passengers<1||input.passengers>v.capacity||input.customer_name.chars().count()<2||input.customer_name.chars().count()>100 {
        return error(400,"INVALID_BOOKING","Periksa tanggal, jumlah penumpang, dan nama.");
    }
    input.origin=orig.to_string();input.destination=dest.to_string();
    let fingerprint=serde_json::to_string(&input).unwrap_or_default();
    let db=env.d1("DB")?;
    if let Some(old)=by_key(&db,&key).await? {
        if old.request_fingerprint!=fingerprint{return error(409,"IDEMPOTENCY_CONFLICT","Kunci telah digunakan untuk permintaan berbeda.");}
        return json_status(&booking_value(&old,true),200);
    }
    let booking_id=gen_code();
    let token=gen_token();
    let created_at=now_iso();
    let total=fare(v,orig,dest,input.passengers);
    let consumed=if v.per_person {input.passengers} else {1};
    // Atomic INSERT ... SELECT mencegah overbooking meski dua permintaan tiba bersamaan.
    // ON CONFLICT idempotency menghindari duplikasi retry setelah timeout.
    let args=[d1val(&booking_id),d1val(&token),d1val(&key),d1val(&fingerprint),
        d1val(v.id),d1val(orig),d1val(dest),d1val(&input.travel_date),
        d1num(input.passengers),d1val(&input.customer_name),d1num(total),d1val(&created_at),
        d1num(consumed),d1num(v.quota)];
    let sql="INSERT INTO bookings (booking_id,access_token,idempotency_key,request_fingerprint,option_id,origin,destination,travel_date,passengers,customer_name,total_price,status,created_at)
             SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'recorded',?12
             WHERE ((SELECT COALESCE(SUM(CASE WHEN option_id='SHUTTLE' THEN passengers ELSE 1 END),0)
                     FROM bookings WHERE option_id=?5 AND origin=?6 AND destination=?7 AND travel_date=?8 AND status='recorded') + ?13) <= ?14
             ON CONFLICT(idempotency_key) DO NOTHING";
    db.prepare(sql).bind(&args)?.run().await?;
    if let Some(b)=db.prepare("SELECT * FROM bookings WHERE booking_id=?1 LIMIT 1").bind(&[d1val(&booking_id)])?.first::<BookingRow>(None).await? {
        return json_status(&booking_value(&b,true),201);
    }
    if let Some(b)=by_key(&db,&key).await?{
        if b.request_fingerprint!=fingerprint{return error(409,"IDEMPOTENCY_CONFLICT","Kunci telah digunakan untuk data lain.");}
        return json_status(&booking_value(&b,true),200);
    }
    error(409,"FULL","Kuota kendaraan tidak mencukupi untuk rute dan tanggal ini.")
}

async fn lookup_booking(req:Request, env:Env, id:&str)->Result<Response>{
    if !id.starts_with("TR-") || id.len()<6 || id.len()>30 {return error(404,"NOT_FOUND","Booking tidak ditemukan.");}
    let token=req.headers().get("X-Booking-Token")?.unwrap_or_default();
    if token.len()<10{return error(401,"TOKEN_REQUIRED","Kode akses privat wajib diisi.");}
    let db=env.d1("DB")?;
    let args=[d1val(id),d1val(&token)];
    let row=db.prepare("SELECT * FROM bookings WHERE booking_id=?1 AND access_token=?2 LIMIT 1").bind(&args)?.first::<BookingRow>(None).await?;
    match row{Some(b)=>Response::from_json(&booking_value(&b,false)),None=>error(404,"NOT_FOUND","Booking tidak ditemukan atau kode akses tidak cocok.")}
}

fn partner_base(env:&Env,var_name:&str,fallback:&str)->Result<String>{
    let raw=env.var(var_name).map(|v|v.to_string()).unwrap_or_else(|_|fallback.to_string());
    let url=Url::parse(raw.trim()).map_err(|_|worker::Error::RustError("Invalid partner URL".into()))?;
    if url.scheme()!="https"||url.host_str().is_none()||!url.username().is_empty()||url.password().is_some()||url.query().is_some()||url.fragment().is_some(){
        return Err(worker::Error::RustError("Partner URL must be HTTPS".into()));
    }
    Ok(raw.trim_end_matches('/').to_string())
}
async fn partner_json(env:&Env, var:&str, fallback:&str,path:&str,query:&[(&str,&str)]) -> Result<Value>{
    let base=partner_base(env,var,fallback)?;
    let mut url=Url::parse(&format!("{base}{path}"))?;
    for (name,value) in query {url.query_pairs_mut().append_pair(name,value);}
    let mut result=Fetch::Url(url).send().await?;
    if result.status_code()!=200 {return Err(worker::Error::RustError("Partner unavailable".into()));}
    let value=result.json::<Value>().await?;
    Ok(value)
}
async fn live_hotels(req:Request,env:Env)->Result<Response>{
    let Some(city)=q(&req,"city").and_then(|v|region(&v)) else {return error(400,"INVALID_REGION","Pilih wilayah DIY yang valid.");};
    let fetched=partner_json(&env,"HOTEL_API_BASE_URL",HOTEL_DEFAULT,"/api/v1/hotels",&[("city",city)]).await;
    let Ok(list)=fetched else {return error(502,"HOTEL_UNAVAILABLE","Tidak bisa memuat data Hotel JogjaStay.");};
    let Some(items)=list.as_array() else {return error(502,"HOTEL_BAD_RESPONSE","Format katalog Hotel tidak valid.");};
    let result:Vec<Value>=items.iter().filter(|h|h.get("hotelId").and_then(Value::as_str).is_some()
        && h.get("name").and_then(Value::as_str).is_some()
        && h.get("city").and_then(Value::as_str).and_then(region)==Some(city))
        .map(|h|json!({"hotelId":h.get("hotelId"),"name":h.get("name"),"city":city,"area":h.get("area"),"imageUrl":h.get("imageUrl")})).collect();
    Response::from_json(&json!({"source":"JogjaStay Hotel Service","city":city,"hotels":result,"total":result.len(),"live":true}))
}
async fn live_wisata(req:Request,env:Env)->Result<Response>{
    let Some(city)=q(&req,"region").and_then(|v|region(&v)) else {return error(400,"INVALID_REGION","Pilih wilayah DIY yang valid.");};
    let slug=region_slug(city);
    let fetched=partner_json(&env,"WISATA_API_BASE_URL",WISATA_DEFAULT,"/api/v1/destinations",&[("region",slug),("limit","40")]).await;
    let Ok(list)=fetched else {return error(502,"WISATA_UNAVAILABLE","Tidak bisa memuat data Wisata Jogja.");};
    let Some(items)=list.as_array() else {return error(502,"WISATA_BAD_RESPONSE","Format katalog Wisata tidak valid.");};
    let result:Vec<Value>=items.iter().filter(|w|w.get("id").and_then(Value::as_i64).is_some_and(|id|id>0)
        && w.get("name").and_then(Value::as_str).is_some()
        && w.get("region").and_then(Value::as_str)==Some(slug))
        .map(|w|json!({"destinationId":w.get("id"),"name":w.get("name"),"city":city,"price":w.get("price"),"description":w.get("description")})).collect();
    Response::from_json(&json!({"source":"Wisata Jogja Service","city":city,"destinations":result,"total":result.len(),"live":true}))
}

async fn search_options(req:Request,env:Env)->Result<Response>{
    let origin=q(&req,"origin").and_then(|v|region(&v));
    let dest=q(&req,"destination").and_then(|v|region(&v));
    let date=q(&req,"date").unwrap_or_default();
    let pax=q(&req,"passengers").and_then(|v|v.parse::<i64>().ok());
    let (Some(orig),Some(dest),Some(pax))=(origin,dest,pax) else {return error(400,"INVALID_SEARCH","Isi asal, tujuan, tanggal dan 1–8 penumpang.");};
    if !valid_date(&date)||pax<1||pax>8{return error(400,"INVALID_SEARCH","Tanggal atau jumlah penumpang tidak valid.");}
    let db=env.d1("DB")?;
    let mut options=Vec::with_capacity(3);
    for v in VEHICLES { let left=remaining(&db,v,orig,dest,&date).await?;options.push(option_json(v,orig,dest,&date,pax,left)); }
    Response::from_json(&json!({"options":options,"simulation":true}))
}

fn text_response(text:&str,content_type:&str)->Result<Response>{
    let mut r=Response::ok(text)?;
    r.headers_mut().set("Content-Type",content_type)?;
    r.headers_mut().set("X-Content-Type-Options","nosniff")?;
    r.headers_mut().set("Cache-Control","no-cache")?;
    Ok(r)
}

#[event(fetch)]
pub async fn main(req:Request,env:Env,_ctx:Context)->Result<Response>{
    let path=req.path();
    if path.starts_with("/api/") && req.method()==Method::Options {
        let mut r=Response::empty()?.with_status(204);
        r.headers_mut().set("Access-Control-Allow-Origin","*")?;
        r.headers_mut().set("Access-Control-Allow-Methods","GET, POST, OPTIONS")?;
        r.headers_mut().set("Access-Control-Allow-Headers","Content-Type, Idempotency-Key, X-Booking-Token")?;
        r.headers_mut().set("Access-Control-Max-Age","600")?;
        return Ok(r);
    }
    let mut response=Router::new()
        .get("/",|_,_|Response::from_html(include_str!("../web/index.html")))
        .get("/static/app.js",|_,_|text_response(include_str!("../web/app.js"),"application/javascript; charset=utf-8"))
        .get("/static/style.css",|_,_|text_response(include_str!("../web/style.css"),"text/css; charset=utf-8"))
        .get("/api/openapi.json",|_,_|text_response(include_str!("../web/openapi.json"),"application/json; charset=utf-8"))
        .get("/health",|_,_|Response::from_json(&json!({"status":"ok","service":"JogjaTrans","backend":"Rust","simulation":true})))
        .get("/api/v1/regions",|_,_|Response::from_json(&json!({"regions":REGIONS})))
        .get_async("/api/v1/transport/options",|req,ctx|async move{search_options(req,ctx.env).await})
        .get("/api/v1/transport/options/:id",|_,ctx|{
            let id=ctx.param("id").map(String::as_str).unwrap_or_default();
            match vehicle(id) {Some(v)=>Response::from_json(&json!({"id":v.id,"name":v.name,"capacity":v.capacity,"perPerson":v.per_person,"description":v.description,"simulation":true})),None=>error(404,"NOT_FOUND","Pilihan kendaraan tidak ditemukan.")}
        })
        .post_async("/api/v1/transport/bookings",|req,ctx|async move{create_booking(req,ctx.env).await})
        .get_async("/api/v1/transport/bookings/:id",|req,ctx|async move{
            let id=ctx.param("id").cloned().unwrap_or_default();lookup_booking(req,ctx.env,&id).await
        })
        .get_async("/api/v1/integrations/hotels",|req,ctx|async move{live_hotels(req,ctx.env).await})
        .get_async("/api/v1/integrations/wisata",|req,ctx|async move{live_wisata(req,ctx.env).await})
        .run(req,env).await?;
    if path.starts_with("/api/"){
        response.headers_mut().set("Access-Control-Allow-Origin","*")?;
        response.headers_mut().set("Access-Control-Allow-Methods","GET, POST, OPTIONS")?;
        response.headers_mut().set("Access-Control-Allow-Headers","Content-Type, Idempotency-Key, X-Booking-Token")?;
        response.headers_mut().set("Cache-Control","no-store")?;
        response.headers_mut().set("X-Content-Type-Options","nosniff")?;
    }
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]fn canonical_regions(){assert_eq!(region("kabupaten-sleman"),Some("Sleman"));assert_eq!(region("Jogja"),None);}
    #[test]fn fares_match_original_go_mvp(){let car=vehicle("CAR").unwrap();assert_eq!(fare(car,"Sleman","Sleman",2),180000);assert_eq!(fare(car,"Sleman","Bantul",2),205000);}
    #[test]fn dates_validate_gregorian(){assert!(parsed_day("2028-02-29").is_some());assert!(parsed_day("2027-02-29").is_none());assert!(parsed_day("2026-13-01").is_none());}
    #[test]fn three_vehicle_modes(){assert_eq!(VEHICLES.len(),3);assert_eq!(VEHICLES[0].quota,8);}
}
