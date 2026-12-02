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
const WISATA_DEFAULT: &str = "https://jogjawisata-service.vercel.app";
const MAX_BODY: usize = 64 * 1024;
include!("rental_extras.rs");
include!("interop.rs");
include!("booking_events.rs");
include!("interop_log.rs");
mod addon_interop;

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

// CRS_PR01_COMMIT — pemetaan canonical dari kamus bersama versi 0.1.0.
fn region(s: &str) -> Option<&'static str> {
    let v=s.trim().to_lowercase().replace('-', " ").replace('_', " ");
    match v.trim() {
        "kota yogyakarta" | "kota jogja" | "kota yogya" | "yogyakarta city" => Some("Kota Yogyakarta"),
        "sleman" | "kabupaten sleman" | "kab sleman" | "kab. sleman" => Some("Sleman"),
        "bantul" | "kabupaten bantul" | "kab bantul" | "kab. bantul" => Some("Bantul"),
        "gunungkidul" | "kabupaten gunung kidul" | "kabupaten gunungkidul" | "gunung kidul" | "kab. gunung kidul" => Some("Gunungkidul"),
        "kulon progo" | "kabupaten kulon progo" | "kabupaten kulonprogo" | "kulonprogo" | "kab. kulon progo" => Some("Kulon Progo"),
        _ => None,
    }
}
fn region_concept_id(s: &str) -> Option<&'static str> {
    match s {
        "Kota Yogyakarta" => Some("diy:kota-yogyakarta"),
        "Sleman" => Some("diy:kabupaten-sleman"),
        "Bantul" => Some("diy:kabupaten-bantul"),
        "Gunungkidul" => Some("diy:kabupaten-gunungkidul"),
        "Kulon Progo" => Some("diy:kabupaten-kulon-progo"),
        _ => None,
    }
}
fn region_slug(s: &str) -> &'static str {
    match s {
        "Kota Yogyakarta" => "kota-yogyakarta",
        "Sleman" => "kabupaten-sleman",
        "Bantul" => "kabupaten-bantul",
        "Gunungkidul" => "kabupaten-gunungkidul",
        "Kulon Progo" => "kabupaten-kulon-progo",
        _ => "",
    }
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
// 22 URL-safe characters encode the full random UUID (122 random bits for v4).
// Previously issued 32-character tokens remain valid; only newly issued ones are shorter.
fn gen_token() -> String {
    let id=Uuid::new_v4();
    let bytes=id.as_bytes();
    let chars=b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut token=String::with_capacity(22);
    for chunk in bytes.chunks(3){
        let a=chunk[0] as usize;
        let b=if chunk.len()>1 {chunk[1] as usize} else {0};
        let c=if chunk.len()>2 {chunk[2] as usize} else {0};
        token.push(chars[a>>2] as char);
        token.push(chars[((a&3)<<4)|(b>>4)] as char);
        if chunk.len()>1 {token.push(chars[((b&15)<<2)|(c>>6)] as char);}
        if chunk.len()>2 {token.push(chars[c&63] as char);}
    }
    token
}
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
    json!({"id":v.id,"provider":"transport","entityType":"transport_trip","resourceId":v.id,"originRegionId":region_concept_id(orig),"destinationRegionId":region_concept_id(dest),"imageUrl":null,"name":v.name,"capacity":v.capacity,"price":fare(v,orig,dest,pax),"unitPrice":fare(v,orig,dest,1),"priceUnit":if v.per_person {"person"}else{"trip"},"currency":"IDR","perPerson":v.per_person,"quotaAvailable":quota,"available":available,"description":v.description,"origin":orig,"destination":dest,"travelDate":date,"passengers":pax,"priceType":"SIMULATED"})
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
// Field CRS tambahan; status lama tetap dipertahankan untuk kompatibilitas.
fn reservation_state(status: &str) -> &'static str {
    match status {
        "recorded" => "requested",
        "contacted" => "in_review",
        "confirmed" => "reserved",
        "cancelled" => "cancelled",
        _ => "unknown",
    }
}
fn booking_value(b:&BookingRow,include_token:bool)->Value {
    let mut v=json!({"bookingId":b.booking_id,"optionId":b.option_id,"origin":b.origin,"destination":b.destination,"travelDate":b.travel_date,"passengers":b.passengers,"customerName":b.customer_name,"totalPrice":b.total_price,"currency":"IDR","status":b.status,"reservationState":reservation_state(&b.status),"paymentState":"not_applicable","createdAt":b.created_at,"simulation":true});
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
    let mut result=if var=="HOTEL_API_BASE_URL" {
        env.service("HOTEL_SERVICE")?.fetch(url.to_string(),None).await?
    } else { Fetch::Url(url).send().await? };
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


// Rental harian: terpisah dari API perjalanan yang sudah digunakan Itinerary.
#[derive(Clone, Copy)]
struct RentalVehicle {
    id: &'static str,
    name: &'static str,
    kind: &'static str,
    category: &'static str,
    transmission: &'static str,
    seats: i64,
    daily_price: i64,
    driver_daily: i64,
    stock: i64,
    description: &'static str,
}
const RENTAL_VEHICLES: [RentalVehicle; 100] = [
    RentalVehicle { id:"HONDA_BEAT", name:"Honda BeAT", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:70000, driver_daily:0, stock:6, description:"Honda BeAT untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"SCOOPY", name:"Honda Scoopy", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:85000, driver_daily:0, stock:7, description:"Honda Scoopy untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_GENIO", name:"Honda Genio", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:70000, driver_daily:0, stock:6, description:"Honda Genio untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_VARIO_125", name:"Honda Vario 125", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:75000, driver_daily:0, stock:6, description:"Honda Vario 125 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_VARIO_160", name:"Honda Vario 160", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:75000, driver_daily:0, stock:6, description:"Honda Vario 160 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_MIO_M3", name:"Yamaha Mio M3", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:80000, driver_daily:0, stock:6, description:"Yamaha Mio M3 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_GEAR_125", name:"Yamaha Gear 125", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:80000, driver_daily:0, stock:6, description:"Yamaha Gear 125 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_FAZZIO", name:"Yamaha Fazzio", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:85000, driver_daily:0, stock:6, description:"Yamaha Fazzio untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_GRAND_FILANO", name:"Yamaha Grand Filano", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:85000, driver_daily:0, stock:6, description:"Yamaha Grand Filano untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"SUZUKI_ADDRESS_FI", name:"Suzuki Address FI", kind:"motor", category:"matic", transmission:"Otomatis", seats:2, daily_price:90000, driver_daily:0, stock:6, description:"Suzuki Address FI untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"NMAX", name:"Yamaha NMAX", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:135000, driver_daily:0, stock:5, description:"Yamaha NMAX untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_AEROX_155", name:"Yamaha Aerox 155", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:125000, driver_daily:0, stock:4, description:"Yamaha Aerox 155 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_LEXI_LX_155", name:"Yamaha Lexi LX 155", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:130000, driver_daily:0, stock:4, description:"Yamaha Lexi LX 155 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_PCX_160", name:"Honda PCX 160", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:135000, driver_daily:0, stock:4, description:"Honda PCX 160 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_ADV_160", name:"Honda ADV 160", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:140000, driver_daily:0, stock:4, description:"Honda ADV 160 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_XMAX_250", name:"Yamaha XMAX 250", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:145000, driver_daily:0, stock:4, description:"Yamaha XMAX 250 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_FORZA_250", name:"Honda Forza 250", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:150000, driver_daily:0, stock:4, description:"Honda Forza 250 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_NMAX_TURBO", name:"Yamaha NMAX Turbo", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:155000, driver_daily:0, stock:4, description:"Yamaha NMAX Turbo untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"HONDA_PCX_150", name:"Honda PCX 150", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:160000, driver_daily:0, stock:4, description:"Honda PCX 150 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"YAMAHA_AEROX_ALPHA", name:"Yamaha Aerox Alpha", kind:"motor", category:"maxi", transmission:"Otomatis", seats:2, daily_price:160000, driver_daily:0, stock:4, description:"Yamaha Aerox Alpha untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_LX_125", name:"Vespa LX 125", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:180000, driver_daily:0, stock:2, description:"Vespa LX 125 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_S_125", name:"Vespa S 125", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:185000, driver_daily:0, stock:2, description:"Vespa S 125 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_PRIMAVERA_150", name:"Vespa Primavera 150", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:190000, driver_daily:0, stock:2, description:"Vespa Primavera 150 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_SPRINT_150", name:"Vespa Sprint 150", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:195000, driver_daily:0, stock:2, description:"Vespa Sprint 150 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_GTS_150", name:"Vespa GTS 150", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:205000, driver_daily:0, stock:2, description:"Vespa GTS 150 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_GTS_300", name:"Vespa GTS 300", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:210000, driver_daily:0, stock:2, description:"Vespa GTS 300 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_PRIMAVERA_S", name:"Vespa Primavera S", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:215000, driver_daily:0, stock:2, description:"Vespa Primavera S untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_SPRINT_S", name:"Vespa Sprint S", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:220000, driver_daily:0, stock:2, description:"Vespa Sprint S untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_GTV_300", name:"Vespa GTV 300", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:230000, driver_daily:0, stock:2, description:"Vespa GTV 300 untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"VESPA_SEI_GIORNI", name:"Vespa Sei Giorni", kind:"motor", category:"retro", transmission:"Otomatis", seats:2, daily_price:235000, driver_daily:0, stock:2, description:"Vespa Sei Giorni untuk mobilitas praktis di Yogyakarta." },
    RentalVehicle { id:"BRIO", name:"Honda Brio", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:4, daily_price:300000, driver_daily:175000, stock:4, description:"Honda Brio untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_AGYA", name:"Toyota Agya", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:5, daily_price:300000, driver_daily:180000, stock:4, description:"Toyota Agya untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"DAIHATSU_AYLA", name:"Daihatsu Ayla", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:5, daily_price:310000, driver_daily:180000, stock:4, description:"Daihatsu Ayla untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"SUZUKI_IGNIS", name:"Suzuki Ignis", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:5, daily_price:320000, driver_daily:180000, stock:4, description:"Suzuki Ignis untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"KIA_PICANTO", name:"Kia Picanto", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:5, daily_price:330000, driver_daily:180000, stock:4, description:"Kia Picanto untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"VINFAST_VF_3", name:"VinFast VF 3", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:4, daily_price:275000, driver_daily:180000, stock:4, description:"VinFast VF 3 pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"BYD_ATTO_1", name:"BYD Atto 1", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:5, daily_price:315000, driver_daily:180000, stock:4, description:"BYD Atto 1 pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"WULING_AIRA_EV", name:"Wuling Aira ev", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:4, daily_price:270000, driver_daily:180000, stock:4, description:"Wuling Aira ev pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"SUZUKI_S_PRESSO", name:"Suzuki S-Presso", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:4, daily_price:220000, driver_daily:180000, stock:4, description:"Suzuki S-Presso pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"WULING_AIR_EV", name:"Wuling Air EV", kind:"mobil", category:"city-car", transmission:"Otomatis", seats:4, daily_price:380000, driver_daily:180000, stock:4, description:"Wuling Air EV untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_YARIS", name:"Toyota Yaris", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:395000, driver_daily:200000, stock:3, description:"Toyota Yaris untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"BYD_DOLPHIN", name:"BYD Dolphin", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:400000, driver_daily:200000, stock:3, description:"BYD Dolphin pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"HONDA_CITY_HATCHBACK", name:"Honda City Hatchback", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:420000, driver_daily:200000, stock:3, description:"Honda City Hatchback untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"SUZUKI_BALENO", name:"Suzuki Baleno", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:435000, driver_daily:200000, stock:3, description:"Suzuki Baleno untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MAZDA_2_HATCHBACK", name:"Mazda 2 Hatchback", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:450000, driver_daily:200000, stock:3, description:"Mazda 2 Hatchback untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"WULING_CLOUD_EV", name:"Wuling New Cloud EV", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:385000, driver_daily:200000, stock:3, description:"Wuling New Cloud EV pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"GWM_ORA_03", name:"GWM Ora 03", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:440000, driver_daily:200000, stock:3, description:"GWM Ora 03 pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"WULING_BINGUO_EV", name:"Wuling New BinguoEV", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:355000, driver_daily:200000, stock:3, description:"Wuling New BinguoEV pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"KIA_RIO_HATCHBACK", name:"Kia Rio Hatchback", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:505000, driver_daily:200000, stock:3, description:"Kia Rio Hatchback untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MINI_COOPER_3_DOOR", name:"Mini Cooper 3 Door", kind:"mobil", category:"hatchback", transmission:"Otomatis", seats:5, daily_price:515000, driver_daily:200000, stock:3, description:"Mini Cooper 3 Door untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_VIOS", name:"Toyota Vios", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:480000, driver_daily:225000, stock:2, description:"Toyota Vios untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HONDA_CITY_SEDAN", name:"Honda City Sedan", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:495000, driver_daily:225000, stock:2, description:"Honda City Sedan untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_COROLLA_ALTIS", name:"Toyota Corolla Altis", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:510000, driver_daily:225000, stock:2, description:"Toyota Corolla Altis untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HONDA_CIVIC", name:"Honda Civic", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:530000, driver_daily:225000, stock:2, description:"Honda Civic untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MAZDA_3_SEDAN", name:"Mazda 3 Sedan", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:545000, driver_daily:225000, stock:2, description:"Mazda 3 Sedan untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HYUNDAI_ELANTRA", name:"Hyundai Elantra", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:560000, driver_daily:225000, stock:2, description:"Hyundai Elantra untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_CAMRY", name:"Toyota Camry", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:580000, driver_daily:225000, stock:2, description:"Toyota Camry untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HONDA_ACCORD", name:"Honda Accord", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:595000, driver_daily:225000, stock:2, description:"Honda Accord untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"BMW_320I", name:"BMW 320i", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:610000, driver_daily:225000, stock:2, description:"BMW 320i untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MERCEDES_BENZ_C_CLASS", name:"Mercedes-Benz C-Class", kind:"mobil", category:"sedan", transmission:"Otomatis", seats:5, daily_price:630000, driver_daily:225000, stock:2, description:"Mercedes-Benz C-Class untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"AVANZA", name:"Toyota Avanza", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:425000, driver_daily:200000, stock:5, description:"Toyota Avanza untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"DAIHATSU_XENIA", name:"Daihatsu Xenia", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:435000, driver_daily:225000, stock:5, description:"Daihatsu Xenia untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MITSUBISHI_XPANDER", name:"Mitsubishi Xpander", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:450000, driver_daily:225000, stock:5, description:"Mitsubishi Xpander untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"SUZUKI_ERTIGA", name:"Suzuki Ertiga", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:465000, driver_daily:225000, stock:5, description:"Suzuki Ertiga untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_VELOZ", name:"Toyota Veloz", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:480000, driver_daily:225000, stock:5, description:"Toyota Veloz untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HYUNDAI_STARGAZER", name:"Hyundai Stargazer", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:495000, driver_daily:225000, stock:5, description:"Hyundai Stargazer untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"NISSAN_LIVINA", name:"Nissan Livina", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:510000, driver_daily:225000, stock:5, description:"Nissan Livina untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"WULING_DARION_EV", name:"Wuling Darion EV", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:550000, driver_daily:225000, stock:5, description:"Wuling Darion EV pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_INNOVA_REBORN", name:"Toyota Innova Reborn", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:540000, driver_daily:225000, stock:5, description:"Toyota Innova Reborn untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_INNOVA_ZENIX", name:"Toyota Innova Zenix", kind:"mobil", category:"mpv", transmission:"Otomatis", seats:7, daily_price:555000, driver_daily:225000, stock:5, description:"Toyota Innova Zenix untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_RUSH", name:"Toyota Rush", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:590000, driver_daily:250000, stock:3, description:"Toyota Rush untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"DAIHATSU_TERIOS", name:"Daihatsu Terios", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:610000, driver_daily:250000, stock:3, description:"Daihatsu Terios untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HONDA_HR_V", name:"Honda HR-V", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:630000, driver_daily:250000, stock:3, description:"Honda HR-V untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HYUNDAI_CRETA", name:"Hyundai Creta", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:650000, driver_daily:250000, stock:3, description:"Hyundai Creta untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MITSUBISHI_XFORCE", name:"Mitsubishi Xforce", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:670000, driver_daily:250000, stock:3, description:"Mitsubishi Xforce untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"SUZUKI_XL7", name:"Suzuki XL7", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:690000, driver_daily:250000, stock:3, description:"Suzuki XL7 untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_RAIZE", name:"Toyota Raize", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:710000, driver_daily:250000, stock:3, description:"Toyota Raize untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"KIA_SONET", name:"Kia Sonet", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:730000, driver_daily:250000, stock:3, description:"Kia Sonet untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_FORTUNER", name:"Toyota Fortuner", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:755000, driver_daily:250000, stock:3, description:"Toyota Fortuner untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MITSUBISHI_PAJERO_SPORT", name:"Mitsubishi Pajero Sport", kind:"mobil", category:"suv", transmission:"Otomatis", seats:7, daily_price:775000, driver_daily:250000, stock:3, description:"Mitsubishi Pajero Sport untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_ALPHARD", name:"Toyota Alphard", kind:"mobil", category:"premium", transmission:"Otomatis", seats:7, daily_price:1200000, driver_daily:325000, stock:1, description:"Toyota Alphard untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_VELLFIRE", name:"Toyota Vellfire", kind:"mobil", category:"premium", transmission:"Otomatis", seats:7, daily_price:1240000, driver_daily:325000, stock:1, description:"Toyota Vellfire untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"LEXUS_LM_350H", name:"Lexus LM 350h", kind:"mobil", category:"premium", transmission:"Otomatis", seats:7, daily_price:1280000, driver_daily:325000, stock:1, description:"Lexus LM 350h untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MERCEDES_BENZ_E_CLASS", name:"Mercedes-Benz E-Class", kind:"mobil", category:"premium", transmission:"Otomatis", seats:5, daily_price:1325000, driver_daily:325000, stock:1, description:"Mercedes-Benz E-Class untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"BMW_520I", name:"BMW 520i", kind:"mobil", category:"premium", transmission:"Otomatis", seats:5, daily_price:1365000, driver_daily:325000, stock:1, description:"BMW 520i untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_CAMRY_HYBRID", name:"Toyota Camry Hybrid", kind:"mobil", category:"premium", transmission:"Otomatis", seats:5, daily_price:1410000, driver_daily:325000, stock:1, description:"Toyota Camry Hybrid untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HYUNDAI_IONIQ_5", name:"Hyundai Ioniq 5", kind:"mobil", category:"premium", transmission:"Otomatis", seats:5, daily_price:1450000, driver_daily:325000, stock:1, description:"Hyundai Ioniq 5 untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"BYD_SEAL", name:"BYD Seal", kind:"mobil", category:"premium", transmission:"Otomatis", seats:5, daily_price:1490000, driver_daily:325000, stock:1, description:"BYD Seal untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MAZDA_CX_8", name:"Mazda CX-8", kind:"mobil", category:"premium", transmission:"Otomatis", seats:7, daily_price:1535000, driver_daily:325000, stock:1, description:"Mazda CX-8 untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"KIA_CARNIVAL", name:"Kia Carnival", kind:"mobil", category:"premium", transmission:"Otomatis", seats:7, daily_price:1575000, driver_daily:325000, stock:1, description:"Kia Carnival untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HIACE", name:"Toyota Hiace", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:950000, driver_daily:275000, stock:2, description:"Toyota Hiace Commuter untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_HIACE_PREMIO", name:"Toyota Hiace Premio", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:930000, driver_daily:275000, stock:2, description:"Toyota Hiace Premio untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"ISUZU_ELF_SHORT", name:"Isuzu Elf Short", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:960000, driver_daily:275000, stock:2, description:"Isuzu Elf Short untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"ISUZU_ELF_LONG", name:"Isuzu Elf Long", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:990000, driver_daily:275000, stock:2, description:"Isuzu Elf Long untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MERCEDES_BENZ_SPRINTER", name:"Mercedes-Benz Sprinter", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:1025000, driver_daily:275000, stock:2, description:"Mercedes-Benz Sprinter untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"HYUNDAI_STARIA", name:"Hyundai Staria", kind:"mobil", category:"van", transmission:"Otomatis", seats:9, daily_price:1250000, driver_daily:275000, stock:2, description:"Hyundai Staria pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"NISSAN_NV350", name:"Nissan NV350", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:1085000, driver_daily:275000, stock:2, description:"Nissan NV350 untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"MAXUS_MIFA_9", name:"Maxus Mifa 9", kind:"mobil", category:"van", transmission:"Otomatis", seats:7, daily_price:1200000, driver_daily:275000, stock:2, description:"Maxus Mifa 9 pilihan kendaraan generasi baru untuk perjalanan di Yogyakarta." },
    RentalVehicle { id:"DFSK_GELORA", name:"DFSK Gelora", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:1150000, driver_daily:275000, stock:2, description:"DFSK Gelora untuk perjalanan nyaman di Yogyakarta." },
    RentalVehicle { id:"TOYOTA_HIACE_LUXURY", name:"Toyota Hiace Luxury", kind:"mobil", category:"van", transmission:"Manual", seats:12, daily_price:1180000, driver_daily:275000, stock:2, description:"Toyota Hiace Luxury untuk perjalanan nyaman di Yogyakarta." },
];
fn rental_vehicle(id:&str)->Option<RentalVehicle>{
    RENTAL_VEHICLES.iter().copied().find(|v|v.id==id)
}
fn rental_dates(start:&str,end:&str)->Option<i64>{
    if !valid_date(start)||!valid_date(end){return None;}
    let days=parsed_day(end)?-parsed_day(start)?+1;
    if !(1..=30).contains(&days){return None;}
    Some(days)
}
fn rental_price(v:RentalVehicle,days:i64,with_driver:bool)->i64{
    days*(v.daily_price + if with_driver {v.driver_daily} else {0})
}
#[derive(Deserialize)]
struct RentalUsed { used:i64 }
#[derive(Deserialize)]
struct RentalUsedRow { vehicle_id:String, used:i64 }
#[derive(Deserialize)]
struct RentalStockNumber {stock:i64}
#[derive(Deserialize)]
struct RentalStockOverride {vehicle_id:String,stock:i64}
async fn rental_stock(db:&D1Database,v:RentalVehicle)->Result<i64>{
    let row=db.prepare("SELECT stock FROM rental_stock_overrides WHERE vehicle_id=?1 LIMIT 1")
        .bind(&[d1val(v.id)])?.first::<RentalStockNumber>(None).await?;
    Ok(row.map(|r|r.stock).unwrap_or(v.stock))
}

async fn rental_remaining(db:&D1Database, v:RentalVehicle, start:&str,end:&str)->Result<i64>{
    let args=[d1val(v.id),d1val(end),d1val(start)];
    let used=db.prepare("SELECT COUNT(*) AS used FROM rental_inventory_commitments WHERE vehicle_id=?1 AND status IN ('recorded','contacted','confirmed') AND start_date<=?2 AND end_date>=?3")
        .bind(&args)?.first::<RentalUsed>(None).await?.map(|r|r.used).unwrap_or(0);
    Ok((rental_stock(db,v).await?-used).max(0))
}
fn rental_vehicle_json(v:RentalVehicle, start:&str,end:&str,days:i64,with_driver:bool,remaining:i64)->Value{
    json!({"id":v.id,"provider":"transport","entityType":"vehicle_rental","resourceId":v.id,"regionId":null,"price":v.daily_price,"priceUnit":"day","priceType":"SIMULATED","simulation":true,"imageUrl":null,"name":v.name,"type":v.kind,"category":v.category,
        "transmission":v.transmission,"seats":v.seats,"dailyPrice":v.daily_price,
        "driverDailyPrice":v.driver_daily,"withDriver":with_driver,
        "driverAvailable":v.kind=="mobil","days":days,"totalPrice":rental_price(v,days,with_driver),
        "startDate":start,"endDate":end,"unitsAvailable":remaining,
        "available":remaining>0,"description":v.description,"currency":"IDR"})
}
async fn rental_catalog(req:Request,env:Env)->Result<Response>{
    let start=q(&req,"startDate").unwrap_or_default();
    let end=q(&req,"endDate").unwrap_or_default();
    let Some(days)=rental_dates(&start,&end) else { return error(400,"INVALID_DATES","Pilih tanggal sewa yang valid (maksimal 30 hari, hingga 180 hari ke depan)."); };
    let kind=q(&req,"type").unwrap_or_else(||"all".to_string());
    let category=q(&req,"category").unwrap_or_else(||"all".to_string());
    let driver=q(&req,"withDriver").unwrap_or_else(||"false".to_string());
    if !["all","motor","mobil"].contains(&kind.as_str()) ||
       !["all","matic","maxi","retro","city-car","hatchback","sedan","mpv","suv","premium","van"].contains(&category.as_str()) ||
       !["true","false"].contains(&driver.as_str()) { return error(400,"INVALID_FILTER","Filter kendaraan tidak dikenal."); }
    let with_driver=driver=="true";
    if with_driver && kind=="motor" { return error(400,"DRIVER_NOT_AVAILABLE","Motor hanya tersedia lepas kunci."); }
    let db=env.d1("DB")?;
    // Satu query agregat, bukan satu query D1 per model (100 kendaraan).
    let args=[d1val(&end),d1val(&start)];
    let used=db.prepare("SELECT vehicle_id, COUNT(*) AS used FROM rental_inventory_commitments WHERE status IN ('recorded','contacted','confirmed') AND start_date<=?1 AND end_date>=?2 GROUP BY vehicle_id")
        .bind(&args)?.all().await?.results::<RentalUsedRow>()?;
    let overrides=db.prepare("SELECT vehicle_id,stock FROM rental_stock_overrides").all().await?.results::<RentalStockOverride>()?;
    let mut vehicles=Vec::with_capacity(RENTAL_VEHICLES.len());
    for v in RENTAL_VEHICLES {
        if kind!="all" && v.kind!=kind { continue; }
        if category!="all" && v.category!=category { continue; }
        if with_driver && v.kind!="mobil" { continue; }
        let taken=used.iter().find(|r|r.vehicle_id==v.id).map(|r|r.used).unwrap_or(0);
        let stock=overrides.iter().find(|o|o.vehicle_id==v.id).map(|o|o.stock).unwrap_or(v.stock);
        vehicles.push(rental_vehicle_json(v,&start,&end,days,with_driver,(stock-taken).max(0)));
    }
    Response::from_json(&json!({"vehicles":vehicles,"startDate":start,"endDate":end,"days":days,"currency":"IDR","priceType":"SIMULATED","simulation":true}))
}
#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RentalBookingInput {
    vehicle_id:String,
    start_date:String,
    end_date:String,
    with_driver:bool,
    customer_name:String,
    customer_phone:String,
    #[serde(default,skip_serializing_if="Option::is_none")]
    payment_method:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    expected_total_price:Option<i64>,
}
#[derive(Deserialize)]
struct RentalBookingRow {
    booking_id:String,
    access_token:String,
    request_fingerprint:String,
    vehicle_id:String,
    start_date:String,
    end_date:String,
    with_driver:i64,
    customer_name:String,
    customer_phone:String,
    rental_days:i64,
    total_price:i64,
    status:String,
    created_at:String,
}
fn historical_vehicle_name(id:&str)->Option<&'static str>{
    match id {
        "HYUNDAI_GRAND_I10" => Some("Hyundai Grand i10"),
        "RENAULT_KWID" => Some("Renault Kwid"),
        "DATSUN_GO" => Some("Datsun GO"),
        "SUZUKI_KARIMUN_WAGON_R" => Some("Suzuki Karimun Wagon R"),
        "HONDA_JAZZ" => Some("Honda Jazz"),
        "VOLKSWAGEN_POLO" => Some("Volkswagen Polo"),
        "TOYOTA_STARLET" => Some("Toyota Starlet"),
        "HYUNDAI_I20" => Some("Hyundai i20"),
        "HONDA_MOBILIO" => Some("Honda Mobilio"),
        "HYUNDAI_H_1" => Some("Hyundai H-1"),
        "KIA_TRAVELLO" => Some("Kia Travello"),
        _ => None,
    }
}
fn rental_booking_value(r:&RentalBookingRow, include_token:bool)->Value{
    let name=rental_vehicle(&r.vehicle_id).map(|v|v.name).or_else(||historical_vehicle_name(&r.vehicle_id)).unwrap_or("Kendaraan");
    let mut data=json!({"bookingId":r.booking_id,"vehicleId":r.vehicle_id,"vehicleName":name,
        "startDate":r.start_date,"endDate":r.end_date,"days":r.rental_days,
        "withDriver":r.with_driver==1,"customerName":r.customer_name,"priceType":"SIMULATED","simulation":true,
        "totalPrice":r.total_price,"currency":"IDR","status":r.status,"reservationState":reservation_state(&r.status),"paymentState":"not_applicable","createdAt":r.created_at});
    if include_token {data["accessToken"]=json!(r.access_token);}
    data
}
async fn rental_by_key(db:&D1Database,key:&str)->Result<Option<RentalBookingRow>>{
    db.prepare("SELECT * FROM rental_bookings WHERE idempotency_key=?1 LIMIT 1")
        .bind(&[d1val(key)])?.first::<RentalBookingRow>(None).await
}
async fn rental_create(mut req:Request,env:Env)->Result<Response>{
    let request_url=req.url()?;
    let source_host=request_url.host_str().unwrap_or_default();
    let key=req.headers().get("Idempotency-Key")?.unwrap_or_default();
    if key.len()<16||key.len()>100||!key.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'||c==b'_') {
        return error(400,"IDEMPOTENCY_REQUIRED","Idempotency-Key unik 16–100 karakter diperlukan.");
    }
    if req.headers().get("Content-Type")?.map(|v|!v.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan Content-Type application/json.");
    }
    let body=req.bytes().await?;
    if body.len()>MAX_BODY{return error(413,"TOO_LARGE","Data pemesanan terlalu besar.");}
    let Ok(mut input)=serde_json::from_slice::<RentalBookingInput>(&body) else {
        return error(400,"BAD_JSON","Format pemesanan tidak valid.");
    };
    let Some(v)=rental_vehicle(&input.vehicle_id) else {return error(400,"INVALID_VEHICLE","Kendaraan tidak dikenal.");};
    let Some(days)=rental_dates(&input.start_date,&input.end_date) else {return error(400,"INVALID_DATES","Tanggal sewa tidak valid.");};
    if input.with_driver && v.kind!="mobil" {return error(400,"DRIVER_NOT_AVAILABLE","Motor hanya tersedia lepas kunci.");}
    input.customer_name=input.customer_name.trim().to_string();
    input.customer_phone=input.customer_phone.trim().to_string();
    if input.customer_name.chars().count()<2 || input.customer_name.chars().count()>100 ||
       input.customer_phone.chars().count()<9 || input.customer_phone.chars().count()>20 ||
       !input.customer_phone.chars().all(|c|c.is_ascii_digit()||c=='+'||c==' '||c=='-') {
        return error(400,"INVALID_CUSTOMER","Periksa nama dan nomor kontak pemesan.");
    }
    let payment_method=input.payment_method.as_deref().unwrap_or("cash_on_pickup");
    if !rental_payment_method_valid(payment_method) {
        return error(400,"INVALID_PAYMENT_METHOD","Metode pembayaran tidak tersedia.");
    }
    let fingerprint=serde_json::to_string(&input).unwrap_or_default();
    let db=env.d1("DB")?;
    if let Some(old)=rental_by_key(&db,&key).await?{
        if old.request_fingerprint!=fingerprint {return error(409,"IDEMPOTENCY_CONFLICT","Kunci digunakan untuk pemesanan berbeda.");}
        ensure_rental_payment(&db,&old.booking_id,payment_method).await?;
        return addon_interop::booking_response(rental_booking_public(&db,&old,true).await?,&env,source_host,200);
    }
    let booking_id=format!("RT-{}",Uuid::new_v4().simple().to_string()[..10].to_uppercase());
    let access_token=gen_token();
    let created_at=now_iso();
    let total=rental_price(v,days,input.with_driver);
    if input.expected_total_price.is_some_and(|expected|expected!=total) {
        return error(409,"PRICE_CHANGED","Harga rental berubah. Periksa kembali harga terbaru sebelum memesan.");
    }
    // INSERT bersyarat mengecek bentrok tanggal di dalam satu statement SQLite.
    // UNIQUE idempotency_key menjaga retry tidak membuat pemesanan ganda.
    let args=[d1val(&booking_id),d1val(&access_token),d1val(&key),d1val(&fingerprint),
        d1val(v.id),d1val(&input.start_date),d1val(&input.end_date),
        d1num(if input.with_driver {1} else {0}),d1val(&input.customer_name),d1val(&input.customer_phone),
        d1num(days),d1num(total),d1val(&created_at),d1num(v.stock)];
    let sql="INSERT INTO rental_bookings
        (booking_id,access_token,idempotency_key,request_fingerprint,vehicle_id,start_date,end_date,with_driver,customer_name,customer_phone,rental_days,total_price,status,created_at)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'recorded',?13
        WHERE (SELECT COUNT(*) FROM rental_inventory_commitments
               WHERE vehicle_id=?5 AND status IN ('recorded','contacted','confirmed') AND start_date<=?7 AND end_date>=?6) < COALESCE((SELECT stock FROM rental_stock_overrides WHERE vehicle_id=?5),?14)
        ON CONFLICT(idempotency_key) DO NOTHING";
    db.prepare(sql).bind(&args)?.run().await?;
    if let Some(row)=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 LIMIT 1")
        .bind(&[d1val(&booking_id)])?.first::<RentalBookingRow>(None).await? {
        ensure_rental_payment(&db,&row.booking_id,payment_method).await?;
        return addon_interop::booking_response(rental_booking_public(&db,&row,true).await?,&env,source_host,201);
    }
    if let Some(old)=rental_by_key(&db,&key).await?{
        if old.request_fingerprint!=fingerprint {return error(409,"IDEMPOTENCY_CONFLICT","Kunci digunakan untuk pemesanan berbeda.");}
        ensure_rental_payment(&db,&old.booking_id,payment_method).await?;
        return addon_interop::booking_response(rental_booking_public(&db,&old,true).await?,&env,source_host,200);
    }
    error(409,"FULL","Unit kendaraan tidak tersedia pada rentang tanggal tersebut.")
}
// Public-facing rental status lookup: booking ID + customer phone, read-only.
// The private token remains internal for add-on writes and legacy integrations.
// Phone and booking code are sent in a POST body, never in URLs.
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RentalPhoneLookupInput{
    booking_id:String,
    customer_phone:String,
}
fn normalized_rental_phone(input:&str)->Option<String>{
    if input.len()>32 || !input.chars().all(|c|c.is_ascii_digit()||c=='+'||c==' '||c=='-'){
        return None;
    }
    let digits:String=input.chars().filter(|c|c.is_ascii_digit()).collect();
    let phone=if let Some(rest)=digits.strip_prefix("62"){
        format!("0{rest}")
    }else if digits.starts_with('8'){
        format!("0{digits}")
    }else{digits};
    if !phone.starts_with("08") || !(9..=15).contains(&phone.len()){return None;}
    Some(phone)
}
async fn rental_lookup_phone(mut req:Request,env:Env)->Result<Response>{
    if req.headers().get("Content-Type")?
        .map(|v|!v.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");
    }
    let body=req.bytes().await?;
    if body.len()>256{return error(413,"TOO_LARGE","Data pencarian terlalu panjang.");}
    let Ok(input)=serde_json::from_slice::<RentalPhoneLookupInput>(&body) else{
        return error(400,"BAD_JSON","Masukkan kode booking dan nomor HP.");
    };
    let booking_id=input.booking_id.trim().to_uppercase();
    let valid_code=booking_id.len()==13 && booking_id.starts_with("RT-") &&
        booking_id[3..].bytes().all(|c|c.is_ascii_uppercase()||c.is_ascii_digit());
    let Some(phone)=normalized_rental_phone(&input.customer_phone) else{
        return error(400,"INVALID_LOOKUP","Periksa kode booking dan nomor HP.");
    };
    if !valid_code{return error(400,"INVALID_LOOKUP","Periksa kode booking dan nomor HP.");}
    let db=env.d1("DB")?;
    // Bounded attempts per Cloudflare-verified client IP in ten-minute windows.
    // Store only a SHA-256-derived key, never the phone number or raw IP.
    let client=req.headers().get("CF-Connecting-IP")?.unwrap_or_else(||"unknown".to_string());
    let bucket=(js_sys::Date::now() as i64)/600_000;
    let key={
        use sha2::{Digest,Sha256};
        format!("{:x}",Sha256::digest(format!("rental-status-v1:{client}").as_bytes()))
    };
    db.prepare("INSERT INTO rental_lookup_limits(request_key,window_id,attempts) VALUES(?1,?2,1) ON CONFLICT(request_key,window_id) DO UPDATE SET attempts=attempts+1")
        .bind(&[d1val(&key),d1num(bucket)])?.run().await?;
    let count=db.prepare("SELECT attempts AS used FROM rental_lookup_limits WHERE request_key=?1 AND window_id=?2")
        .bind(&[d1val(&key),d1num(bucket)])?.first::<Used>(None).await?.map(|x|x.used).unwrap_or(0);
    // Opportunistic, bounded cleanup: keep 24h of counters and all active windows.
    // Cleanup failure must not disable lookup or bypass the enforced rate limit.
    let _=db.prepare("DELETE FROM rental_lookup_limits WHERE rowid IN (SELECT rowid FROM rental_lookup_limits WHERE window_id < ?1 ORDER BY window_id LIMIT 200)")
        .bind(&[d1num(bucket-144)])?.run().await;
    if count>15{return error(429,"TOO_MANY_REQUESTS","Terlalu banyak percobaan. Coba kembali beberapa saat lagi.");}
    let row=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 LIMIT 1")
        .bind(&[d1val(&booking_id)])?.first::<RentalBookingRow>(None).await?;
    let Some(row)=row else{
        return error(404,"NOT_FOUND","Kode booking atau nomor HP tidak cocok.");
    };
    let stored=normalized_rental_phone(&row.customer_phone);
    if !stored.as_deref().is_some_and(|v|staff_constant_equal(v,&phone)){
        return error(404,"NOT_FOUND","Kode booking atau nomor HP tidak cocok.");
    }
    let full=rental_booking_public(&db,&row,false).await?;
    // Deliberately omit customer name, contact number, private token, and write credentials.
    let addon_orders=addon_interop::recorded_orders(&db,&booking_id).await?;
    Response::from_json(&json!({
        "bookingId":full["bookingId"],"vehicleName":full["vehicleName"],
        "startDate":full["startDate"],"endDate":full["endDate"],
        "totalPrice":full["totalPrice"],"status":full["status"],
        "reservationState":full["reservationState"],"paymentMethod":full["paymentMethod"],
        "paymentState":full["paymentState"],"paymentChannel":full["paymentChannel"],"addonInterests":full["addonInterests"],
        "addonOrders":addon_orders,"originBasket":addon_interop::origin_public(&db,&booking_id).await?
    }))
}
async fn rental_lookup(req:Request,env:Env,id:&str)->Result<Response>{
    if !id.starts_with("RT-")||id.len()<6||id.len()>30 {return error(404,"NOT_FOUND","Reservasi tidak ditemukan.");}
    let token=req.headers().get("X-Booking-Token")?.unwrap_or_default();
    if token.len()<10 {return error(401,"TOKEN_REQUIRED","Kode akses diperlukan.");}
    let db=env.d1("DB")?;
    let row=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 AND access_token=?2 LIMIT 1")
        .bind(&[d1val(id),d1val(&token)])?.first::<RentalBookingRow>(None).await?;
    match row {Some(r)=>{let mut data=rental_booking_public(&db,&r,false).await?;data["originBasket"]=addon_interop::origin_public(&db,id).await?;addon_interop::booking_response(data,&env,req.url()?.host_str().unwrap_or_default(),200)},
        None=>error(404,"NOT_FOUND","Reservasi tidak ditemukan atau kode akses salah.")}
}

// Staff session: rahasia kata sandi berada di Cloudflare Secrets, bukan dalam source.
fn staff_digest(value:&str)->String { use sha2::{Digest,Sha256}; format!("{:x}",Sha256::digest(value.as_bytes())) }
fn staff_constant_equal(a:&str,b:&str)->bool {
    let left=a.as_bytes(); let right=b.as_bytes(); let mut different=left.len()^right.len();
    for index in 0..left.len().max(right.len()) {
        different |= (left.get(index).copied().unwrap_or(0) ^ right.get(index).copied().unwrap_or(0)) as usize;
    }
    different==0
}
#[derive(Deserialize)]
struct StaffLoginInput {username:String,password:String}
#[derive(Deserialize)]
struct StaffSessionRow {username:String}
#[derive(Deserialize)]
struct StaffCount {total:i64}
#[derive(Deserialize)]
struct StaffRecent {booking_id:String,vehicle_id:String,start_date:String,end_date:String,status:String,total_price:i64,customer_name:String,customer_phone:String,payment_method:Option<String>,payment_status:Option<String>,paid_by:Option<String>,addon_hotel_name:Option<String>,addon_wisata:Option<String>,addon_region:Option<String>}
fn staff_token(req:&Request)->Result<Option<String>> {
    let cookies=req.headers().get("Cookie")?.unwrap_or_default();
    Ok(cookies.split(';').filter_map(|part|part.trim().strip_prefix("jt_staff=")).find(|v|v.len()==64 && v.bytes().all(|b|b.is_ascii_hexdigit())).map(str::to_string))
}
async fn staff_authorized(db:&D1Database,token:&str)->Result<Option<String>> {
    let args=[d1val(&staff_digest(token)),d1num(js_sys::Date::now() as i64)];
    Ok(db.prepare("SELECT username FROM staff_sessions WHERE session_hash=?1 AND expires_at_ms>?2 LIMIT 1")
       .bind(&args)?.first::<StaffSessionRow>(None).await?.map(|r|r.username))
}
async fn staff_login(mut req:Request,env:Env)->Result<Response>{
    let secret=match env.secret("JOGJATRANS_STAFF_PASSWORD") {Ok(value)=>value.to_string(),Err(_)=>return error(503,"STAFF_NOT_CONFIGURED","Login staf belum diaktifkan. Atur JOGJATRANS_STAFF_PASSWORD di Cloudflare Secrets.")};
    if secret.len()<12 {return error(503,"STAFF_NOT_CONFIGURED","Kata sandi staf di Cloudflare harus minimal 12 karakter.");}
    let body=req.bytes().await?;
    if body.len()>4096 {return error(413,"TOO_LARGE","Permintaan terlalu besar.");}
    let Ok(input)=serde_json::from_slice::<StaffLoginInput>(&body) else {return error(400,"INVALID_LOGIN","Format login tidak valid.");};
    if input.password.len()>256 || input.username!="admin" || !staff_constant_equal(&input.password,&secret) {
        return error(401,"UNAUTHORIZED","Nama pengguna atau kata sandi salah.");
    }
    let token=format!("{}{}",Uuid::new_v4().simple(),Uuid::new_v4().simple());
    let expire=js_sys::Date::now() as i64 + 28_800_000;
    let db=env.d1("DB")?;
    let args=[d1val(&staff_digest(&token)),d1val("admin"),d1num(expire),d1val(&now_iso())];
    db.prepare("INSERT INTO staff_sessions(session_hash,username,expires_at_ms,created_at) VALUES (?1,?2,?3,?4)")
        .bind(&args)?.run().await?;
    let mut response=Response::from_json(&json!({"authenticated":true,"username":"admin"}))?;
    response.headers_mut().set("Set-Cookie",&format!("jt_staff={token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800"))?;
    response.headers_mut().set("Cache-Control","no-store")?;
    Ok(response)
}
async fn staff_summary(req:Request,env:Env)->Result<Response>{
    let Some(token)=staff_token(&req)? else {return error(401,"UNAUTHORIZED","Masuk sebagai staf terlebih dahulu.");};
    let db=env.d1("DB")?;
    let Some(username)=staff_authorized(&db,&token).await? else {return error(401,"UNAUTHORIZED","Sesi staf tidak berlaku. Masuk kembali.");};
    let rental=db.prepare("SELECT COUNT(*) AS total FROM rental_bookings").first::<StaffCount>(None).await?.map(|r|r.total).unwrap_or(0);
    let transport=db.prepare("SELECT COUNT(*) AS total FROM bookings").first::<StaffCount>(None).await?.map(|r|r.total).unwrap_or(0);
    let recent=db.prepare("SELECT b.booking_id,b.vehicle_id,b.start_date,b.end_date,b.status,b.total_price,b.customer_name,b.customer_phone,o.payment_method,o.payment_status,o.paid_by,o.addon_hotel_name,o.addon_wisata,o.addon_region FROM rental_bookings b LEFT JOIN rental_booking_options o ON o.booking_id=b.booking_id ORDER BY b.created_at DESC LIMIT 20")
        .all().await?.results::<StaffRecent>()?;
    let values=db.prepare("SELECT COALESCE(SUM(CASE WHEN status IN ('recorded','contacted','confirmed') AND end_date >= date('now') THEN total_price ELSE 0 END),0) AS active_value, COALESCE(SUM(CASE WHEN status='confirmed' THEN total_price ELSE 0 END),0) AS confirmed_value, COALESCE(SUM(CASE WHEN status IN ('recorded','contacted','confirmed') AND end_date >= date('now') THEN 1 ELSE 0 END),0) AS active_count FROM rental_bookings")
        .first::<StaffBookingValues>(None).await?.unwrap_or(StaffBookingValues{active_value:0,confirmed_value:0,active_count:0});
    let recent:Vec<Value>=recent.iter().map(|r|json!({"bookingId":r.booking_id,"vehicleId":r.vehicle_id,
        "startDate":r.start_date,"endDate":r.end_date,"status":r.status,"totalPrice":r.total_price,"customerName":r.customer_name,"customerPhone":r.customer_phone,
        "paymentMethod":r.payment_method,"paymentState":r.payment_status,"paymentChannel":if r.payment_status.as_deref()==Some("paid")&&r.paid_by.as_deref().is_some_and(|s|s.starts_with("origin:")){"origin_simulated"}else if r.payment_status.as_deref()==Some("paid")&&r.paid_by.as_deref().is_some_and(|s|s.starts_with("interop:")){"partner_simulated"}else{"pickup"},"addonHotelName":r.addon_hotel_name,
        "addonRegion":r.addon_region,
        "addonWisata":r.addon_wisata.as_ref().and_then(|x|serde_json::from_str::<Value>(x).ok()).unwrap_or(json!([]))})).collect();
    Response::from_json(&json!({"username":username,"rentalBookings":rental,"transportBookings":transport,
        "vehicleModels":RENTAL_VEHICLES.len(),"recent":recent, "activeBookingValue":values.active_value,"confirmedBookingValue":values.confirmed_value,"activeBookings":values.active_count}))
}
#[derive(Deserialize)]
struct StaffStatusInput {status:String}
#[derive(Deserialize)]
struct StaffStatusRow {status:String}
// Admin saja yang dapat memperbarui status; pelanggan hanya membaca memakai token booking.
async fn staff_update_status(mut req:Request,env:Env,id:&str)->Result<Response>{
    if !id.starts_with("RT-") || id.len()>30 || id.len()<10 {return error(404,"NOT_FOUND","Reservasi tidak ditemukan.");}
    let Some(token)=staff_token(&req)? else {return error(401,"UNAUTHORIZED","Masuk sebagai staf terlebih dahulu.");};
    let db=env.d1("DB")?;
    if staff_authorized(&db,&token).await?.is_none(){return error(401,"UNAUTHORIZED","Sesi staf tidak berlaku.");}
    // Pertahanan tambahan terhadap permintaan lintas situs yang membawa cookie admin.
    let origin=req.headers().get("Origin")?.unwrap_or_default();
    let expected=req.url()?.origin().ascii_serialization();
    if origin!=expected {return error(403,"INVALID_ORIGIN","Permintaan harus berasal dari situs JogjaTrans.");}
    if req.headers().get("Content-Type")?.map(|x|!x.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");
    }
    let body=req.bytes().await?;
    if body.len()>512 {return error(413,"TOO_LARGE","Permintaan terlalu besar.");}
    let Ok(input)=serde_json::from_slice::<StaffStatusInput>(&body) else {return error(400,"BAD_JSON","Data status tidak valid.");};
    let sql=match input.status.as_str(){
        "contacted"=>"UPDATE rental_bookings SET status='contacted' WHERE booking_id=?1 AND status='recorded'",
        "confirmed"=>"UPDATE rental_bookings SET status='confirmed' WHERE booking_id=?1 AND status IN ('recorded','contacted')",
        "cancelled"=>{if addon_interop::origin_exists(&db,id).await?{return error(409,"BASKET_EXISTS","Pembatalan keranjang perlu pemeriksaan.");} "UPDATE rental_bookings SET status='cancelled' WHERE booking_id=?1 AND status IN ('recorded','contacted','confirmed') AND NOT EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1)"},
        _=>return error(400,"INVALID_STATUS","Status yang diperbolehkan: contacted, confirmed, cancelled.")
    };
    db.prepare(sql).bind(&[d1val(id)])?.run().await?;
    let row=db.prepare("SELECT status FROM rental_bookings WHERE booking_id=?1 LIMIT 1")
        .bind(&[d1val(id)])?.first::<StaffStatusRow>(None).await?;
    match row{
        None=>error(404,"NOT_FOUND","Reservasi tidak ditemukan."),
        Some(row) if row.status==input.status=>Response::from_json(&json!({"bookingId":id,"status":row.status})),
        Some(_)=>error(409,"INVALID_TRANSITION","Status tidak dapat diubah dari kondisi sekarang. Segarkan halaman.")
    }
}


// Read-only inventory and order values: accessible only after admin authentication.
#[derive(Deserialize)]
struct StaffBookingValues {active_value:i64,confirmed_value:i64,active_count:i64}
async fn staff_inventory(req:Request,env:Env)->Result<Response>{
    let Some(token)=staff_token(&req)? else {return error(401,"UNAUTHORIZED","Masuk sebagai staf terlebih dahulu.");};
    let db=env.d1("DB")?;
    if staff_authorized(&db,&token).await?.is_none(){return error(401,"UNAUTHORIZED","Sesi staf tidak berlaku.");}
    let start=q(&req,"startDate").unwrap_or_default();
    let end=q(&req,"endDate").unwrap_or_default();
    if rental_dates(&start,&end).is_none(){return error(400,"INVALID_DATES","Rentang tanggal inventaris tidak valid.");}
    let used=db.prepare("SELECT vehicle_id, COUNT(*) AS used FROM rental_inventory_commitments WHERE status IN ('recorded','contacted','confirmed') AND start_date<=?1 AND end_date>=?2 GROUP BY vehicle_id")
        .bind(&[d1val(&end),d1val(&start)])?.all().await?.results::<RentalUsedRow>()?;
    let overrides=db.prepare("SELECT vehicle_id,stock FROM rental_stock_overrides")
        .all().await?.results::<RentalStockOverride>()?;
    let mut rows=Vec::with_capacity(RENTAL_VEHICLES.len());
    let mut total_units=0i64;
    let mut used_units=0i64;
    for v in RENTAL_VEHICLES {
        let stock=overrides.iter().find(|o|o.vehicle_id==v.id).map(|o|o.stock).unwrap_or(v.stock);
        let taken=used.iter().find(|r|r.vehicle_id==v.id).map(|r|r.used).unwrap_or(0);
        total_units+=stock;
        used_units+=taken;
        rows.push(json!({"id":v.id,"name":v.name,"type":v.kind,"category":v.category,
            "dailyPrice":v.daily_price,"driverDailyPrice":v.driver_daily,
            "stock":stock,"unitsBooked":taken,"unitsAvailable":(stock-taken).max(0),
            "available":stock>taken,"currency":"IDR"}));
    }
    let model_count=rows.len();
    Response::from_json(&json!({"startDate":start,"endDate":end,"vehicles":rows,
        "totalModels":model_count,"totalUnits":total_units,"bookedUnits":used_units,
        "availableUnits":(total_units-used_units).max(0)}))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StaffStockInput {stock:i64}
#[derive(Deserialize)]
struct StockPeak {needed:i64}
async fn staff_update_stock(mut req:Request,env:Env,id:&str)->Result<Response>{
    let Some(vehicle)=rental_vehicle(id) else {return error(404,"NOT_FOUND","Model kendaraan tidak dikenal.");};
    let Some(token)=staff_token(&req)? else {return error(401,"UNAUTHORIZED","Masuk sebagai staf terlebih dahulu.");};
    let db=env.d1("DB")?;
    if staff_authorized(&db,&token).await?.is_none(){return error(401,"UNAUTHORIZED","Sesi staf tidak berlaku.");}
    let origin=req.headers().get("Origin")?.unwrap_or_default();
    if origin!=req.url()?.origin().ascii_serialization(){return error(403,"INVALID_ORIGIN","Permintaan harus dari situs JogjaTrans.");}
    if req.headers().get("Content-Type")?.map(|s|!s.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");
    }
    let bytes=req.bytes().await?;
    if bytes.len()>128 {return error(413,"TOO_LARGE","Permintaan terlalu besar.");}
    let Ok(input)=serde_json::from_slice::<StaffStockInput>(&bytes) else {return error(400,"BAD_JSON","Stok tidak valid.");};
    if !(0..=999).contains(&input.stock){return error(400,"INVALID_STOCK","Stok harus bilangan bulat 0–999.");}
    let now=now_iso();
    let today=now.get(..10).unwrap_or("1970-01-01");
    // Maximum simultaneous bookings across future dates. Inclusive end dates are respected.
    // The subquery is evaluated at each booking's future start date (or today).
    let peak_sql="SELECT COALESCE(MAX((
        SELECT COUNT(*) FROM rental_inventory_commitments b2
        WHERE b2.vehicle_id=?1 AND b2.status IN ('recorded','contacted','confirmed')
        AND b2.start_date<=CASE WHEN b1.start_date<?2 THEN ?2 ELSE b1.start_date END
        AND b2.end_date>=CASE WHEN b1.start_date<?2 THEN ?2 ELSE b1.start_date END
    )),0) AS needed FROM rental_inventory_commitments b1
    WHERE b1.vehicle_id=?1 AND b1.status IN ('recorded','contacted','confirmed') AND b1.end_date>=?2";
    let needed=db.prepare(peak_sql).bind(&[d1val(id),d1val(today)])?
        .first::<StockPeak>(None).await?.map(|p|p.needed).unwrap_or(0);
    if input.stock<needed {return error(409,"STOCK_RESERVED",&format!("Masih ada {} unit terpesan pada tanggal yang bertabrakan. Stok tidak boleh di bawah jumlah tersebut.",needed));}
    // Write is conditional as an additional safeguard against a concurrent new booking.
    // Only staff may write; a lower stock than concurrent reservations is rejected.
    let sql="INSERT INTO rental_stock_overrides(vehicle_id,stock,updated_at)
        SELECT ?1,?2,?3 WHERE ?2 >= COALESCE((
            SELECT MAX((SELECT COUNT(*) FROM rental_inventory_commitments b2
                WHERE b2.vehicle_id=?1 AND b2.status IN ('recorded','contacted','confirmed')
                AND b2.start_date<=CASE WHEN b1.start_date<?4 THEN ?4 ELSE b1.start_date END
                AND b2.end_date>=CASE WHEN b1.start_date<?4 THEN ?4 ELSE b1.start_date END))
            FROM rental_inventory_commitments b1 WHERE b1.vehicle_id=?1
            AND b1.status IN ('recorded','contacted','confirmed') AND b1.end_date>=?4
        ),0)
        ON CONFLICT(vehicle_id) DO UPDATE SET stock=excluded.stock,updated_at=excluded.updated_at";
    db.prepare(sql).bind(&[d1val(id),d1num(input.stock),d1val(&now),d1val(today)])?.run().await?;
    let current=rental_stock(&db,vehicle).await?;
    if current!=input.stock{return error(409,"STOCK_CHANGED","Stok tidak dapat diperbarui. Segarkan halaman dan periksa pesanan terbaru.");}
    Response::from_json(&json!({"id":id,"stock":current,"reservedPeak":needed,"updatedAt":now}))
}

async fn staff_logout(req:Request,env:Env)->Result<Response>{
    if let Some(token)=staff_token(&req)? {
        let db=env.d1("DB")?;
        db.prepare("DELETE FROM staff_sessions WHERE session_hash=?1").bind(&[d1val(&staff_digest(&token))])?.run().await?;
    }
    let mut response=Response::from_json(&json!({"authenticated":false}))?;
    response.headers_mut().set("Set-Cookie","jt_staff=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0")?;
    response.headers_mut().set("Cache-Control","no-store")?;
    Ok(response)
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
    let log_start=interop_now();
    let log_op=path.strip_prefix("/api/v1/interop/").and_then(|p|log_operation(p,if req.method()==Method::Post{"POST"}else{"GET"}));
    let log_peer=if log_enabled(&env)&&log_op.is_some(){if log_op==Some("BOOKING_EVENTS"){booking_event_peer(&req,&env)}else{interop_auth(&req,&env)}}else{None};
    let log_db=if log_peer.is_some(){env.d1("DB").ok()}else{None};
    let raw_trace=req.headers().get("traceparent")?.unwrap_or_default();
    let trace_replaced=!raw_trace.is_empty()&&log_parse_trace(&raw_trace).is_none();
    let log_trace=log_parse_trace(&raw_trace).map(str::to_owned).unwrap_or_else(||Uuid::new_v4().simple().to_string());
    let log_key=if log_op==Some("HOLD"){interop_key(&req)}else{None};
    let mut response=Router::new()
        .get("/",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/mobil",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/motor",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/kendaraan",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/reservasi",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/cek-booking",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/layanan",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/login",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/staff",|_,_|Response::from_html(include_str!("../web/v2.html")))
        .get("/versi-lama",|_,_|Response::from_html(include_str!("../web/index.html")))
        .get("/static/app.js",|_,_|text_response(include_str!("../web/app.js"),"application/javascript; charset=utf-8"))
        .get("/static/style.css",|_,_|text_response(include_str!("../web/style.css"),"text/css; charset=utf-8"))
        .get("/static/rentals.css",|_,_|text_response(include_str!("../web/rentals.css"),"text/css; charset=utf-8"))
        .get("/static/rentals.js",|_,_|text_response(include_str!("../web/rentals.js"),"application/javascript; charset=utf-8"))
        .get("/static/v2.css",|_,_|text_response(include_str!("../web/v2.css"),"text/css; charset=utf-8"))
        .get("/static/v2.js",|_,_|text_response(include_str!("../web/v2.js"),"application/javascript; charset=utf-8"))
        .get("/api/openapi.json",|_,_|text_response(include_str!("../web/openapi.json"),"application/json; charset=utf-8"))
        .get("/health",|_,_|Response::from_json(&json!({"status":"ok","service":"JogjaTrans","backend":"Rust","simulation":true})))
        .get("/api/v1/health",|_,_|Response::from_json(&json!({"status":"ok","service":"JogjaTrans","backend":"Rust","simulation":true})))
        .get("/api/v1/semantic",|_,_|{
            let vocabulary:Value=serde_json::from_str(include_str!("../crs-vocabulary.json"))
                .expect("CRS vocabulary is validated by tests");
            Response::from_json(&vocabulary)
        })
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
        .post_async("/api/v1/staff/login",|req,ctx|async move{staff_login(req,ctx.env).await})
        .get_async("/api/v1/staff/catalog-events",|req,ctx|async move{staff_booking_events(req,ctx.env,false,true).await})
        .post_async("/api/v1/staff/catalog-events/sync",|req,ctx|async move{staff_booking_events(req,ctx.env,true,true).await})
        .get_async("/api/v1/staff/booking-events",|req,ctx|async move{staff_booking_events(req,ctx.env,false,false).await})
        .post_async("/api/v1/staff/booking-events/sync",|req,ctx|async move{staff_booking_events(req,ctx.env,true,false).await})
        .get_async("/api/v1/staff/summary",|req,ctx|async move{staff_summary(req,ctx.env).await})
        .get_async("/api/v1/staff/inventory",|req,ctx|async move{staff_inventory(req,ctx.env).await})
        .post_async("/api/v1/staff/inventory/:id",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();staff_update_stock(req,ctx.env,&id).await})
        .post_async("/api/v1/staff/logout",|req,ctx|async move{staff_logout(req,ctx.env).await})
        .post_async("/api/v1/staff/bookings/:id/status",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();staff_update_status(req,ctx.env,&id).await})
        .post_async("/api/v1/staff/bookings/:id/payment",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();staff_mark_paid(req,ctx.env,&id).await})
        .get_async("/api/v1/interop/log",|req,ctx|async move{log_page_response(req,ctx.env).await})
        .get_async("/api/v1/interop/catalog-events",|req,ctx|async move{rental_catalog_events(req,ctx.env).await})
        .get_async("/api/v1/interop/booking-events",|req,ctx|async move{rental_booking_events(req,ctx.env).await})
        .get_async("/api/v1/interop/capabilities",|req,ctx|async move{interop_capabilities(req,ctx.env).await})
        .get_async("/api/v1/interop/offers",|req,ctx|async move{interop_offers(req,ctx.env).await})
        .post_async("/api/v1/interop/holds",|req,ctx|async move{interop_create(req,ctx.env).await})
        .get_async("/api/v1/interop/holds/:id",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();interop_action(req,ctx.env,&id,"get").await})
        .post_async("/api/v1/interop/holds/:id/confirm",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();interop_action(req,ctx.env,&id,"confirm").await})
        .post_async("/api/v1/interop/holds/:id/release",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();interop_action(req,ctx.env,&id,"release").await})
        .post_async("/api/v1/interop/holds/:id/cancel",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();interop_action(req,ctx.env,&id,"cancel").await})
        .get_async("/api/v1/rentals/vehicles",|req,ctx|async move{rental_catalog(req,ctx.env).await})
        .get("/api/v1/rentals/vehicles/:id",|_,ctx|{
            let id=ctx.param("id").map(String::as_str).unwrap_or_default();
            match rental_vehicle(id){
                Some(v)=>Response::from_json(&json!({"id":v.id,"name":v.name,"type":v.kind,"category":v.category,
                    "transmission":v.transmission,"seats":v.seats,"dailyPrice":v.daily_price,
                    "driverDailyPrice":v.driver_daily,"driverAvailable":v.kind=="mobil",
                    "description":v.description,"currency":"IDR","provider":"transport","entityType":"vehicle_rental","resourceId":v.id,"regionId":null,"price":v.daily_price,"priceUnit":"day","priceType":"SIMULATED","simulation":true})),
                None=>error(404,"NOT_FOUND","Kendaraan tidak ditemukan.")
            }
        })
        .post_async("/api/v1/rentals/bookings",|req,ctx|async move{rental_create(req,ctx.env).await})
        .post_async("/api/v1/rentals/lookup",|req,ctx|async move{rental_lookup_phone(req,ctx.env).await})
        .get_async("/api/v1/rentals/bookings/:id",|req,ctx|async move{
            let id=ctx.param("id").cloned().unwrap_or_default();rental_lookup(req,ctx.env,&id).await
        })
        .get_async("/api/v1/rentals/bookings/:id/catalog-revisions",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"revisions").await})
        .get_async("/api/v1/rentals/bookings/:id/origin-checkout",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"status").await})
        .post_async("/api/v1/rentals/bookings/:id/origin-cancel-all",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"cancel-all").await})
        .post_async("/api/v1/rentals/bookings/:id/origin-cancel",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"cancel").await})
        .post_async("/api/v1/rentals/bookings/:id/origin-refund",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"refund").await})
        .post_async("/api/v1/rentals/bookings/:id/origin-checkout",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"checkout").await})
        .post_async("/api/v1/rentals/bookings/:id/origin-reconcile",|req,ctx|async move{let id=ctx.param("id").cloned().unwrap_or_default();addon_interop::origin_route(req,ctx.env,&id,"reconcile").await})
        .post_async("/api/v1/rentals/bookings/:id/options",|req,ctx|async move{
            let id=ctx.param("id").cloned().unwrap_or_default();rental_save_options(req,ctx.env,&id).await
        })
        .run(req,env).await?;
    if let (Some(db),Some(peer),Some(op))=(log_db,log_peer,log_op){
        let mut data=Value::Null;
        if (200..300).contains(&response.status_code()){
            let id=path.strip_prefix("/api/v1/interop/holds/").and_then(|p|p.split('/').next());
            let column=if log_key.is_some(){"idempotency_key"}else{"hold_id"};
            if let Some(value)=log_key.as_deref().or(id){
                let sql=format!("SELECT hold_id,request_fingerprint,idempotency_key,external_ref,offer_id,vehicle_id,start_date,end_date,with_driver,total_price,state,expires_at_ms,booking_id FROM interop_holds WHERE partner_id=?1 AND {column}=?2");
                if let Ok(stmt)=db.prepare(&sql).bind(&[d1val(&peer),d1val(value)]){
                    if let Ok(Some(row))=stmt.first::<InteropHoldRow>(None).await{if let Ok(v)=interop_value(&db,&row).await{data=v;}}
                }
            }
        }
        let _=log_record(&db,&peer,true,op,Some(response.status_code()),log_start,&Value::Null,&data,None,Some(&log_trace),trace_replaced,None,None).await;
    }
    if path.starts_with("/api/"){
        response.headers_mut().set("Access-Control-Allow-Origin","*")?;
        response.headers_mut().set("Access-Control-Allow-Methods","GET, POST, OPTIONS")?;
        response.headers_mut().set("Access-Control-Allow-Headers","Content-Type, Idempotency-Key, X-Booking-Token")?;
        response.headers_mut().set("Cache-Control","no-store")?;
    }
    response.headers_mut().set("X-Content-Type-Options","nosniff")?;
    response.headers_mut().set("X-Frame-Options","DENY")?;
    response.headers_mut().set("Referrer-Policy","strict-origin-when-cross-origin")?;
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]fn rental_phone_formats(){
        assert_eq!(normalized_rental_phone("0812-3456-7890"),Some("081234567890".to_string()));
        assert_eq!(normalized_rental_phone("+62 812 3456 7890"),Some("081234567890".to_string()));
        assert_eq!(normalized_rental_phone("81234567890"),Some("081234567890".to_string()));
        assert!(normalized_rental_phone("abc").is_none());
    }
    #[test]fn canonical_regions(){assert_eq!(region("kabupaten-sleman"),Some("Sleman"));assert_eq!(region("Jogja"),None);}
    #[test]fn fares_match_original_go_mvp(){let car=vehicle("CAR").unwrap();assert_eq!(fare(car,"Sleman","Sleman",2),180000);assert_eq!(fare(car,"Sleman","Bantul",2),205000);}
    #[test]fn dates_validate_gregorian(){assert!(parsed_day("2028-02-29").is_some());assert!(parsed_day("2027-02-29").is_none());assert!(parsed_day("2026-13-01").is_none());}
    #[test]fn three_vehicle_modes(){assert_eq!(VEHICLES.len(),3);assert_eq!(VEHICLES[0].quota,8);}
}

#[event(scheduled)]
pub async fn scheduled(_event:ScheduledEvent,env:Env,_ctx:ScheduleContext){
    if log_enabled(&env){if let Ok(db)=env.d1("DB"){let _=log_prune(&db).await;}}
    if scheduled_booking_events(&env).await.is_err(){console_error!("Scheduled booking event sync failed");}
    if addon_interop::scheduled_origin_recovery(&env).await.is_err(){console_error!("Scheduled origin recovery failed");}
}
