//! Preparatory server-only consumer for PR_TRANSPORTASI, phase 2.
//! No route or checkout invokes this module until the team's cross-test gate passes.
//! Wire shapes are based on JogjaStay's lodging provider and the supplied Wisata patch;
//! they are not a substitute for the missing master YAML.
#![allow(dead_code)]
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use wasm_bindgen::JsValue;
use worker::{Env, Fetch, Headers, Method, Request, RequestInit, RequestRedirect, Url};

const PREFIX: &str = "/api/v1/interop";
const HOTEL_PROD: &str = "https://jogjastay-hotel-service.jogjawisata.workers.dev";
const HOTEL_STAGE: &str = "https://jogjastay-interop-02.jogjawisata.workers.dev";
const WISATA_STAGE: &str = "https://jogjawisata-interop-staging.vercel.app";
const WISATA_PROD: &str = "https://jogjawisata-service.vercel.app";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all="lowercase")]
pub(crate) enum Partner { Hotel, Wisata }
impl Partner {
    fn name(self) -> &'static str { match self { Self::Hotel => "hotel", Self::Wisata => "wisata" } }
    fn entity(self) -> &'static str { match self { Self::Hotel => "lodging", Self::Wisata => "tourist_attraction" } }
    fn flag(self) -> &'static str { match self { Self::Hotel => "HOTEL_DIRECT_BOOKING_ENABLED", Self::Wisata => "WISATA_DIRECT_BOOKING_ENABLED" } }
    fn token(self) -> &'static str { match self { Self::Hotel => "HOTEL_INTEROP_TOKEN", Self::Wisata => "WISATA_INTEROP_TOKEN" } }
    fn origin_var(self) -> &'static str { match self { Self::Hotel => "HOTEL_API_BASE_URL", Self::Wisata => "WISATA_API_BASE_URL" } }
}
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Failure { Disabled, InvalidInput, NotReady, Rejected(u16, String), Unknown }
type Outcome<T> = std::result::Result<T, Failure>;

fn valid_id(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn field<'a>(v: &'a Value, key: &str) -> Outcome<&'a str> {
    v.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or(Failure::Unknown)
}
fn selected_origin(partner: Partner, source_host: &str, configured: &str) -> Outcome<&'static str> {
    let expected = match (partner, source_host) {
        (Partner::Hotel, "jogjatrans-service.jogjawisata.workers.dev") => HOTEL_PROD,
        (Partner::Hotel, "jogjatrans-interop-02.jogjawisata.workers.dev") => HOTEL_STAGE,
        (Partner::Wisata, "jogjatrans-service.jogjawisata.workers.dev") => WISATA_PROD,
        (Partner::Wisata, "jogjatrans-interop-02.jogjawisata.workers.dev") => WISATA_STAGE,
        _ => return Err(Failure::Disabled),
    };
    if configured != expected { return Err(Failure::Disabled); }
    Ok(expected)
}
fn ready(p: Partner, data: &Value) -> Outcome<()> {
    if !matches!(data["contract"].as_str(), Some("0.2.0" | "0.3.0")) || data["provider"] != p.name() ||
        data["holds"] != true || data["durableStorage"] != true ||
        data["holdTtlMinutes"].as_u64() != Some(15) ||
        !data["entityTypes"].as_array().is_some_and(|a| a.iter().any(|v| v == p.entity())) ||
        (p == Partner::Hotel && data["endDateExclusive"] != true) {
        return Err(Failure::NotReady);
    }
    Ok(())
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Selection {
    pub(crate) start: String,
    pub(crate) end: String,
    pub(crate) region: String,
    pub(crate) quantity: u32,
}
impl Selection {
    fn validate(&self, p: Partner) -> Outcome<()> {
        let valid_region = matches!(self.region.as_str(), "diy:kota-yogyakarta" | "diy:kabupaten-sleman" | "diy:kabupaten-bantul" | "diy:kabupaten-gunungkidul" | "diy:kabupaten-kulon-progo");
        if !valid_region || super::parsed_day(&self.start).is_none() || super::parsed_day(&self.end).is_none() || self.quantity == 0 ||
            (p == Partner::Hotel && (self.end <= self.start || self.quantity != 1)) ||
            (p == Partner::Wisata && (self.start != self.end || self.quantity > 20)) { return Err(Failure::InvalidInput); }
        Ok(())
    }
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Offer {
    partner: Partner,
    id: String,
    resource_id: String,
    total_price: u64,
    name: String,
    expires_at: String,
    selection: Selection,
}
impl Offer {
    fn read(p: Partner, v: &Value, q: &Selection) -> Outcome<Self> {
        let id = field(v, "offerId")?;
        let resource = field(v, "resourceId")?;
        if id.len() > 2048 || resource.len() > 128 ||
            v["provider"] != p.name() || v["entityType"] != p.entity() ||
            v["period"]["startDate"] != q.start || v["period"]["endDate"] != q.end ||
            v["regionId"] != q.region || v["quantity"].as_u64() != Some(q.quantity as u64) ||
            v["remaining"].as_u64().unwrap_or(0) < q.quantity as u64 ||
            v["currency"] != "IDR" || v["priceType"] != "SIMULATED" || v["simulation"] != true {
            return Err(Failure::Unknown);
        }
        let expiry=field(v,"expiresAt")?;
        let name=field(v,"name")?;
        if name.len()>400 || expiry.len()>40 {return Err(Failure::Unknown);}
        Ok(Self { partner:p, id:id.into(), resource_id:resource.into(), name:name.into(), expires_at:expiry.into(),
            total_price:v["totalPrice"].as_u64().ok_or(Failure::Unknown)?, selection:q.clone() })
    }
}
fn hold_body(offer: &Offer, external: &str, name: &str, phone: Option<&str>, email: Option<&str>, consent: bool) -> Outcome<Value> {
    if !consent || !valid_id(external,64) || name.trim().is_empty() || name.len()>120 { return Err(Failure::InvalidInput); }
    // Forward only the required contact fields of the selected provider.
    let customer=match offer.partner {
        Partner::Hotel=>{
            let phone=phone.filter(|s|!s.trim().is_empty()&&s.len()<=50).ok_or(Failure::InvalidInput)?;
            json!({"name":name,"phone":phone})
        },
        Partner::Wisata=>{
            let email=email.map(str::trim).filter(|s|s.len()<=120&&!s.chars().any(char::is_whitespace)).ok_or(Failure::InvalidInput)?;
            let (local,domain)=email.split_once('@').ok_or(Failure::InvalidInput)?;
            if name.trim().chars().count()<2||name.chars().count()>100||local.is_empty()||domain.contains('@')||
                !domain.split_once('.').is_some_and(|(a,b)|!a.is_empty()&&!b.is_empty()) { return Err(Failure::InvalidInput); }
            json!({"name":name,"email":email})
        }
    };
    Ok(json!({"offerId":offer.id,"quantity":offer.selection.quantity,"externalRef":external,
        "consent":true,"customer":customer}))
}
fn response(status: u16, data: Value) -> Outcome<Value> {
    if !data.is_object() { return Err(Failure::Unknown); }
    if (200..300).contains(&status) { return Ok(data); }
    let code = data["code"].as_str().unwrap_or("");
    let known = matches!((status,code),
        (400,"CONSENT_REQUIRED"|"INVALID_HOLD"|"INVALID_CUSTOMER"|"INVALID_QUANTITY"|"BAD_JSON"|"IDEMPOTENCY_REQUIRED") |
        (401,"UNAUTHORIZED") | (409,"NOT_AVAILABLE"|"HOLD_EXPIRED"|"HOLD_RELEASED"|"HOLD_NOT_ACTIVE"|"IDEMPOTENCY_CONFLICT"|"ALREADY_CONFIRMED"|"CANCEL_NOT_ALLOWED") |
        (415,"UNSUPPORTED_MEDIA_TYPE") | (422,"INVALID_OFFER") | (503,"INTEROP_NOT_CONFIGURED"));
    if known { Err(Failure::Rejected(status,code.into())) } else { Err(Failure::Unknown) }
}
fn snapshot(p: Partner, data: Value, id: Option<&str>, external: &str, offer: &Offer) -> Outcome<Value> {
    let hold = field(&data,"holdId")?;
    let state = field(&data,"reservationState")?;
    if p != offer.partner || !valid_id(hold,100) || id.is_some_and(|x|x!=hold) ||
        data["provider"] != p.name() || data["entityType"] != p.entity() ||
        data["externalRef"] != external || data["offerId"] != offer.id ||
        data["resourceId"] != offer.resource_id || data["quantity"].as_u64()!=Some(offer.selection.quantity as u64) ||
        data["startDate"] != offer.selection.start || data["endDate"] != offer.selection.end ||
        data["totalPrice"].as_u64()!=Some(offer.total_price) || data["currency"]!="IDR" ||
        data["simulation"]!=true || !matches!(state,"awaiting_payment"|"reserved"|"cancelled"|"expired") {
        return Err(Failure::Unknown);
    }
    // Wisata clears expiresAt on confirm/release. Only live holds require expiry.
    if state=="awaiting_payment" { let _ = field(&data,"expiresAt")?; }
    if state=="reserved" {
        let v=&data["voucher"];
        if field(v,"code").is_err() || v["totalPrice"].as_u64()!=Some(offer.total_price) ||
           v["currency"]!="IDR" || (p==Partner::Hotel && v["roomId"]!=offer.resource_id) ||
           (p==Partner::Wisata && (v["visitDate"]!=offer.selection.start ||
              v["quantity"].as_u64()!=Some(offer.selection.quantity as u64))) {
            return Err(Failure::Unknown);
        }
    }
    Ok(data)
}
pub(crate) struct Client<'a> {
    env: &'a Env,
    partner: Partner,
    origin: String,
    local_fixture: bool,
    token: String,
    trace_correlation: Option<String>,
}
impl<'a> Client<'a> {
    pub(crate) fn new(env: &'a Env, partner: Partner, source_host: &str) -> Outcome<Self> {
        let enabled = |name: &str| env.var(name).ok().is_some_and(|v| v.to_string()=="true");
        let local_fixture=enabled("INTEROP_LOCAL_FIXTURE_ONLY") && matches!(source_host,"127.0.0.1"|"localhost");
        if (!enabled("INTEROP_CROSS_TEST_APPROVED")&&!local_fixture) || !enabled(partner.flag()) {return Err(Failure::Disabled);}
        let configured=env.var(partner.origin_var()).map_err(|_|Failure::Disabled)?.to_string();
        let origin=if local_fixture {
            let expected=if partner==Partner::Hotel{"http://127.0.0.1:8790"}else{"http://127.0.0.1:8791"};
            if configured!=expected{return Err(Failure::Disabled);}
            expected.to_string()
        }else{selected_origin(partner,source_host,&configured)?.to_string()};
        let token=env.secret(partner.token()).map_err(|_|Failure::Disabled)?.to_string();
        if token.len()<24 || token.bytes().any(|b| b.is_ascii_whitespace() || b.is_ascii_control()) { return Err(Failure::Disabled); }
        Ok(Self{env,partner,origin,local_fixture,token,trace_correlation:None})
    }
    fn with_trace(mut self, correlation:Option<&str>)->Self{
        self.trace_correlation=correlation.filter(|v|valid_trace_correlation(v)).map(str::to_owned);self
    }
    async fn request(&self, method: Method, suffix: &str, query: &[(&str,&str)], key: Option<&str>, body: Option<Value>) -> Outcome<Value> {
        let start=super::interop_now();
        let before=super::log_summary(body.as_ref().unwrap_or(&Value::Null));
        let trace=self.trace_correlation.as_deref().map(|c|origin_traceparent(c,"1111111111111111")[3..35].to_owned());
        let op=super::log_operation(suffix,if method==Method::Post{"POST"}else{"GET"});
        let raw=self.request_raw(method,suffix,query,key,body).await;
        match raw{
            Ok((status,data))=>{super::log_outbound(self.env,self.partner.name(),op,Some(status),start,&before,&data,self.trace_correlation.as_deref(),trace.as_deref()).await;response(status,data)},
            Err(e)=>{super::log_outbound(self.env,self.partner.name(),op,None,start,&before,&Value::Null,self.trace_correlation.as_deref(),trace.as_deref()).await;Err(e)}
        }
    }
    async fn request_raw(&self, method:Method,suffix:&str,query:&[(&str,&str)],key:Option<&str>,body:Option<Value>)->Outcome<(u16,Value)>{
        let unknown = |_| Failure::Unknown;
        let mut url=Url::parse(&format!("{}{}{}",self.origin,PREFIX,suffix)).map_err(|_|Failure::Unknown)?;
        for (k,v) in query { url.query_pairs_mut().append_pair(k,v); }
        let mut headers=Headers::new();
        headers.set("Accept","application/json").map_err(unknown)?;
        headers.set("Authorization",&format!("Bearer {}",self.token)).map_err(unknown)?;
        if let Some(c)=&self.trace_correlation{
            headers.set("X-Correlation-ID",c).map_err(unknown)?;
            headers.set("traceparent",&origin_traceparent(c,&super::Uuid::new_v4().simple().to_string()[..16])).map_err(unknown)?;
        }
        if let Some(k)=key {
            if k.len()<16 || !valid_id(k,100) { return Err(Failure::InvalidInput); }
            headers.set("Idempotency-Key",k).map_err(unknown)?;
        }
        let mut init=RequestInit::new();
        if let Some(v)=body {
            headers.set("Content-Type","application/json").map_err(unknown)?;
            init.with_body(Some(JsValue::from_str(&v.to_string())));
        }
        init.with_method(method).with_headers(headers).with_redirect(RequestRedirect::Manual);
        let req=Request::new_with_init(url.as_str(),&init).map_err(unknown)?;
        let mut res=if self.partner==Partner::Hotel && !self.local_fixture {
            self.env.service("HOTEL_SERVICE").map_err(unknown)?.fetch_request(req).await.map_err(unknown)?
        } else { Fetch::Request(req).send().await.map_err(unknown)? };
        let status=res.status_code();
        if (300..400).contains(&status) { return Err(Failure::Unknown); }
        let kind=res.headers().get("content-type").map_err(unknown)?.unwrap_or_default();
        if !kind.to_ascii_lowercase().contains("application/json") { return Err(Failure::Unknown); }
        let raw=res.bytes().await.map_err(unknown)?;
        if raw.len()>512_000 { return Err(Failure::Unknown); }
        Ok((status,serde_json::from_slice(&raw).map_err(|_|Failure::Unknown)?))
    }
    pub(crate) async fn capabilities(&self) -> Outcome<()> {
        ready(self.partner,&self.request(Method::Get,"/capabilities",&[],None,None).await?)
    }
    pub(crate) async fn offers(&self,q:&Selection) -> Outcome<Vec<Offer>> {
        q.validate(self.partner)?;
        if !super::valid_date(&q.start) || !super::valid_date(&q.end) { return Err(Failure::InvalidInput); }
        self.capabilities().await?;
        let quantity=q.quantity.to_string();
        let query=[("startDate",q.start.as_str()),("endDate",q.end.as_str()),("regionId",q.region.as_str()),
            ("entityType",self.partner.entity()),("quantity",quantity.as_str()),("limit","40")];
        let d=self.request(Method::Get,"/offers",&query,None,None).await?;
        if d["provider"]!=self.partner.name() { return Err(Failure::Unknown); }
        d["offers"].as_array().ok_or(Failure::Unknown)?.iter().map(|v|Offer::read(self.partner,v,q)).collect()
    }
    // The caller must persist the exact offer, external reference and idempotency key before calling.
    // Never replace these values on timeout; recover by replay/status, not by creating a second hold.
    pub(crate) async fn hold(&self,offer:&Offer,external:&str,key:&str,name:&str,phone:Option<&str>,email:Option<&str>,consent:bool) -> Outcome<Value> {
        if offer.partner!=self.partner || key.len()<16 || !valid_id(key,100) { return Err(Failure::InvalidInput); }
        let body=hold_body(offer,external,name,phone,email,consent)?;
        self.capabilities().await?;
        let d=self.request(Method::Post,"/holds",&[],Some(key),Some(body)).await?;
        snapshot(self.partner,d,None,external,offer)
    }
    async fn action(&self,id:&str,external:&str,offer:&Offer,key:Option<&str>,action:Option<&str>) -> Outcome<Value> {
        if !valid_id(id,100) || offer.partner!=self.partner || !valid_id(external,64) { return Err(Failure::InvalidInput); }
        let path=match action { Some(a)=>format!("/holds/{id}/{a}"),None=>format!("/holds/{id}") };
        let method=if action.is_some(){Method::Post}else{Method::Get};
        let d=self.request(method,&path,&[],key,None).await?;
        snapshot(self.partner,d,Some(id),external,offer)
    }
    pub(crate) async fn status(&self,id:&str,external:&str,offer:&Offer) -> Outcome<Value> {
        self.action(id,external,offer,None,None).await
    }
    pub(crate) async fn confirm(&self,id:&str,external:&str,offer:&Offer,key:&str) -> Outcome<Value> {
        self.action(id,external,offer,Some(key),Some("confirm")).await
    }
    pub(crate) async fn release(&self,id:&str,external:&str,offer:&Offer,key:&str) -> Outcome<Value> {
        self.action(id,external,offer,Some(key),Some("release")).await
    }
}

// The draft journal deliberately accepts no untrusted checkout route yet.
// Callers must authenticate the rental owner and verify the selected price and consent.
#[derive(Debug, Deserialize)]
pub(crate) struct Order {
    booking_id:String,
    provider:String,
    external_ref:String,
    request_hash:String,
    offer_json:String,
    hold_key:String,
    state:String,
    hold_id:Option<String>,
    voucher_code:Option<String>,
    payment_state:Option<String>,
    revision:i64,
    send_attempts:i64,
    lease_until_ms:i64,
}
pub(crate) struct Journal<'a> { db:&'a worker::D1Database }
fn digest(v:&str)->String {
    use sha2::{Digest,Sha256};
    format!("{:x}",Sha256::digest(v.as_bytes()))
}
fn order_reference(booking:&str)->String { format!("JT-{}",&digest(&format!("addon-v1:{booking}"))[..32]) }
fn order_key(external:&str,provider:&str,action:&str)->String {
    format!("JT-{}",&digest(&format!("{external}:{provider}:{action}"))[..32])
}
fn definitely_no_hold(status:u16,code:&str)->bool {
    matches!((status,code),(400,"CONSENT_REQUIRED"|"INVALID_HOLD"|"INVALID_CUSTOMER"|"INVALID_QUANTITY"|"BAD_JSON"|"IDEMPOTENCY_REQUIRED") |
        (409,"NOT_AVAILABLE") | (415,"UNSUPPORTED_MEDIA_TYPE") | (422,"INVALID_OFFER"))
}
fn state_from_snapshot(current:&str,provider_state:&str)->Outcome<&'static str> {
    match (current,provider_state) {
        ("creating"|"held","awaiting_payment")=>Ok("held"),
        // A status poll reporting a live hold does not authorize the opposite action.
        ("confirming","awaiting_payment")=>Ok("confirming"),
        ("releasing","awaiting_payment")=>Ok("releasing"),
        ("creating"|"held"|"confirming"|"releasing"|"reserved","reserved")=>Ok("reserved"),
        ("creating"|"held"|"confirming"|"releasing"|"cancelled","cancelled")=>Ok("cancelled"),
        ("creating"|"held"|"confirming"|"releasing"|"expired","expired")=>Ok("expired"),
        _=>Err(Failure::Unknown)
    }
}
impl<'a> Journal<'a> {
    pub(crate) fn new(db:&'a worker::D1Database)->Self {Self{db}}
    async fn load(&self,booking:&str,token:&str,p:Partner)->Outcome<Order> {
        self.db.prepare("SELECT a.* FROM rental_addon_orders a JOIN rental_bookings b ON b.booking_id=a.booking_id WHERE a.booking_id=?1 AND a.provider=?2 AND b.access_token=?3")
            .bind(&[super::d1val(booking),super::d1val(p.name()),super::d1val(token)]).map_err(|_|Failure::Unknown)?
            .first::<Order>(None).await.map_err(|_|Failure::Unknown)?.ok_or(Failure::InvalidInput)
    }
    pub(crate) async fn begin(&self,booking:&str,token:&str,offer:&Offer,name:&str,phone:Option<&str>,email:Option<&str>,consent:bool)->Outcome<Order> {
        let external=order_reference(booking);
        let body=hold_body(offer,&external,name,phone,email,consent)?;
        let request_hash=digest(&format!("{token}:{}",body));
        let offer_json=serde_json::to_string(offer).map_err(|_|Failure::Unknown)?;
        let key=order_key(&external,offer.partner.name(),"hold");
        // An existing order cannot be overwritten by a different price, contact or offer.
        self.db.prepare("INSERT INTO rental_addon_orders(booking_id,provider,external_ref,request_hash,offer_json,hold_key,updated_at) SELECT booking_id,?2,?3,?4,?5,?6,?7 FROM rental_bookings WHERE booking_id=?1 AND access_token=?8 AND status!='cancelled' AND NOT EXISTS(SELECT 1 FROM rental_origin_orders WHERE booking_id=?1) ON CONFLICT DO NOTHING")
            .bind(&[super::d1val(booking),super::d1val(offer.partner.name()),super::d1val(&external),super::d1val(&request_hash),super::d1val(&offer_json),super::d1val(&key),super::d1val(&super::now_iso()),super::d1val(token)])
            .map_err(|_|Failure::Unknown)?.run().await.map_err(|_|Failure::Unknown)?;
        let row=self.load(booking,token,offer.partner).await?;
        if row.request_hash!=request_hash||row.offer_json!=offer_json||row.external_ref!=external||row.hold_key!=key {return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}
        Ok(row)
    }
    async fn update(&self,row:&Order,next:&str,hold:Option<&str>,voucher:Option<&str>,payment:Option<&str>)->Outcome<Order> {
        let optional=|s:Option<&str>|s.map(super::d1val).unwrap_or(JsValue::NULL);
        self.db.prepare("UPDATE rental_addon_orders SET state=?1,hold_id=?2,voucher_code=?3,payment_state=?4,lease_until_ms=0,revision=revision+1,updated_at=?5 WHERE booking_id=?6 AND provider=?7 AND revision=?8 RETURNING *")
            .bind(&[super::d1val(next),optional(hold),optional(voucher),optional(payment),super::d1val(&super::now_iso()),super::d1val(&row.booking_id),super::d1val(&row.provider),JsValue::from_f64(row.revision as f64)])
            .map_err(|_|Failure::Unknown)?.first::<Order>(None).await.map_err(|_|Failure::Unknown)?.ok_or(Failure::Unknown)
    }
    async fn observe(&self,row:&Order,p:Partner,offer:&Offer,data:Value)->Outcome<Order> {
        let data=snapshot(p,data,row.hold_id.as_deref(),&row.external_ref,offer)?;
        let next=state_from_snapshot(&row.state,field(&data,"reservationState")?)?;
        let hold=field(&data,"holdId")?;
        let voucher=if next=="reserved"{Some(field(&data["voucher"],"code")?)}else{None};
        let payment=match data["paymentState"].as_str() {Some("paid")=>Some("paid"),Some("unpaid")=>Some("unpaid"),_=>None};
        self.update(row,next,Some(hold),voucher,payment).await
    }
    async fn claim_create(&self,row:&Order)->Outcome<Order>{
        let now=js_sys::Date::now() as i64;
        self.db.prepare("UPDATE rental_addon_orders SET revision=revision+1,send_attempts=send_attempts+1,lease_until_ms=?1,updated_at=?2 WHERE booking_id=?3 AND provider=?4 AND state='creating' AND revision=?5 AND lease_until_ms<=?6 RETURNING *")
            .bind(&[super::d1num(now+45_000),super::d1val(&super::now_iso()),super::d1val(&row.booking_id),super::d1val(&row.provider),super::d1num(row.revision),super::d1num(now)])
            .map_err(|_|Failure::Unknown)?.first::<Order>(None).await.map_err(|_|Failure::Unknown)?.ok_or(Failure::Unknown)
    }
    // Replays a creating order with the exact original body and idempotency key.
    // An uncertain result leaves the durable creating state intact.
    pub(crate) async fn reserve_hold(&self,client:&Client<'_>,booking:&str,token:&str,offer:&Offer,name:&str,phone:Option<&str>,email:Option<&str>,consent:bool)->Outcome<Order> {
        if client.partner!=offer.partner{return Err(Failure::InvalidInput);}
        client.capabilities().await?;
        let row=self.begin(booking,token,offer,name,phone,email,consent).await?;
        if row.state!="creating" {return Ok(row);}
        let row=self.claim_create(&row).await?;
        // Only a first, serialized, definite pre-hold rejection can terminate a creating order.
        // Conflict or uncertainty might describe a previously created hold: preserve it.
        match client.hold(offer,&row.external_ref,&row.hold_key,name,phone,email,consent).await {
            Ok(data)=>self.observe(&row,offer.partner,offer,data).await,
            Err(Failure::Rejected(status,code)) if row.send_attempts==1 && definitely_no_hold(status,&code)=>{
                self.update(&row,"rejected",None,None,None).await?;
                Err(Failure::Rejected(status,code))
            },
            Err(e)=>{
                // Clear the lease for an explicit retry of exactly the same request.
                // Keep creating, and never infer absence of a hold from a later rejection.
                let _=self.update(&row,"creating",None,None,None).await;
                Err(e)
            }
        }
    }
    // Claim either confirm or release before network I/O; CAS blocks the opposite
    // concurrent action. Timeout keeps that intent. Retry uses the same stable key.
    pub(crate) async fn finish(&self,client:&Client<'_>,booking:&str,token:&str,confirm:bool)->Outcome<Order> {
        let mut row=self.load(booking,token,client.partner).await?;
        let offer:Offer=serde_json::from_str(&row.offer_json).map_err(|_|Failure::Unknown)?;
        let intent=if confirm{"confirming"}else{"releasing"};
        if row.state=="held" {
            row=self.update(&row,intent,row.hold_id.as_deref(),None,row.payment_state.as_deref()).await?;
        }
        if row.state==if confirm{"reserved"}else{"cancelled"} {return Ok(row);}
        if row.state!=intent{return Err(Failure::Rejected(409,"HOLD_NOT_ACTIVE".into()));}
        let id=row.hold_id.as_deref().ok_or(Failure::Unknown)?;
        let action=if confirm{"confirm"}else{"release"};
        let key=order_key(&row.external_ref,&row.provider,action);
        let observed=client.status(id,&row.external_ref,&offer).await?;
        if field(&observed,"reservationState")?!="awaiting_payment" {return self.observe(&row,client.partner,&offer,observed).await;}
        let data=if confirm {client.confirm(id,&row.external_ref,&offer,&key).await?}
                 else {client.release(id,&row.external_ref,&offer,&key).await?};
        self.observe(&row,client.partner,&offer,data).await
    }
    pub(crate) async fn reconcile(&self,client:&Client<'_>,booking:&str,token:&str)->Outcome<Order> {
        let row=self.load(booking,token,client.partner).await?;
        if matches!(row.state.as_str(),"reserved"|"cancelled"|"expired"|"rejected"){return Ok(row);}
        let id=row.hold_id.as_deref().ok_or(Failure::Unknown)?;
        let offer:Offer=serde_json::from_str(&row.offer_json).map_err(|_|Failure::Unknown)?;
        let data=client.status(id,&row.external_ref,&offer).await?;
        self.observe(&row,client.partner,&offer,data).await
    }
}

// Private application action inside the existing rental options endpoint.
// No additional public Contract 0.2 provider endpoint is introduced.
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct DirectInput {
    direct_action:String,
    provider:Partner,
    region:Option<String>,
    start_date:Option<String>,
    end_date:Option<String>,
    quantity:Option<u32>,
    offer_key:Option<String>,
    consent:Option<bool>,
    email:Option<String>,
}
fn offer_key(o:&Offer)->String{digest(&format!("{}:{}",o.partner.name(),o.id))}
fn offer_public(o:&Offer)->Value{
    json!({"offerKey":offer_key(o),"name":o.name,"resourceId":o.resource_id,
        "startDate":o.selection.start,"endDate":o.selection.end,"regionId":o.selection.region,
        "quantity":o.selection.quantity,"totalPrice":o.total_price,"expiresAt":o.expires_at,
        "currency":"IDR","simulation":true})
}
fn order_public(row:&Order)->Outcome<Value>{
    let offer:Offer=serde_json::from_str(&row.offer_json).map_err(|_|Failure::Unknown)?;
    Ok(json!({"provider":row.provider,"externalRef":row.external_ref,"state":row.state,
        "paymentState":row.payment_state,"voucherCode":row.voucher_code,
        "offer":offer_public(&offer)}))
}
impl<'a> Journal<'a>{
    async fn find(&self,booking:&str,token:&str,p:Partner)->Outcome<Option<Order>>{
        self.db.prepare("SELECT a.* FROM rental_addon_orders a JOIN rental_bookings b ON b.booking_id=a.booking_id WHERE a.booking_id=?1 AND a.provider=?2 AND b.access_token=?3")
            .bind(&[super::d1val(booking),super::d1val(p.name()),super::d1val(token)]).map_err(|_|Failure::Unknown)?
            .first::<Order>(None).await.map_err(|_|Failure::Unknown)
    }
    async fn cache_offers(&self,booking:&str,offers:&[Offer])->Outcome<Vec<Value>>{
        let now=js_sys::Date::now() as i64;
        self.db.prepare("DELETE FROM rental_addon_offers WHERE rowid IN (SELECT rowid FROM rental_addon_offers WHERE expires_at_ms<=?1 LIMIT 200)")
            .bind(&[super::d1num(now)]).map_err(|_|Failure::Unknown)?.run().await.map_err(|_|Failure::Unknown)?;
        let mut visible=Vec::new();
        let mut stmts=Vec::new();
        for o in offers.iter().take(40){
            let expiry=js_sys::Date::parse(&o.expires_at);
            if !expiry.is_finite()||expiry<=now as f64||expiry>(now+600_000) as f64{continue;}
            let key=offer_key(o);
            let serialized=serde_json::to_string(o).map_err(|_|Failure::Unknown)?;
            stmts.push(self.db.prepare("INSERT INTO rental_addon_offers(booking_id,provider,offer_key,offer_json,expires_at_ms) VALUES(?1,?2,?3,?4,?5) ON CONFLICT DO NOTHING")
                .bind(&[super::d1val(booking),super::d1val(o.partner.name()),super::d1val(&key),super::d1val(&serialized),super::d1num(expiry as i64)])
                .map_err(|_|Failure::Unknown)?);
            visible.push(offer_public(o));
        }
        if !stmts.is_empty(){self.db.batch(stmts).await.map_err(|_|Failure::Unknown)?;}
        Ok(visible)
    }
    async fn selected(&self,booking:&str,token:&str,p:Partner,key:&str)->Outcome<Offer>{
        if key.len()!=64||!key.bytes().all(|b|b.is_ascii_hexdigit()){return Err(Failure::InvalidInput);}
        if let Some(row)=self.find(booking,token,p).await?{
            let offer:Offer=serde_json::from_str(&row.offer_json).map_err(|_|Failure::Unknown)?;
            if offer_key(&offer)!=key{return Err(Failure::Rejected(409,"IDEMPOTENCY_CONFLICT".into()));}
            return Ok(offer);
        }
        #[derive(Deserialize)] struct Cached{offer_json:String}
        let row=self.db.prepare("SELECT offer_json FROM rental_addon_offers WHERE booking_id=?1 AND provider=?2 AND offer_key=?3 AND expires_at_ms>?4")
            .bind(&[super::d1val(booking),super::d1val(p.name()),super::d1val(key),super::d1num(js_sys::Date::now() as i64)])
            .map_err(|_|Failure::Unknown)?.first::<Cached>(None).await.map_err(|_|Failure::Unknown)?
            .ok_or(Failure::Rejected(422,"INVALID_OFFER".into()))?;
        let offer:Offer=serde_json::from_str(&row.offer_json).map_err(|_|Failure::Unknown)?;
        if offer.partner!=p||offer_key(&offer)!=key{return Err(Failure::Unknown);}
        Ok(offer)
    }
}
fn reply_error(e:Failure)->worker::Result<worker::Response>{
    let (status,code,message)=match e {
        Failure::Disabled|Failure::NotReady=>(503,"DIRECT_BOOKING_NOT_READY".to_string(),"Reservasi langsung belum tersedia. Gunakan tautan mitra."),
        Failure::InvalidInput=>(400,"INVALID_ADDON".to_string(),"Periksa pilihan, tanggal, dan data persetujuan."),
        Failure::Rejected(status,code)=>(status,code,"Permintaan ditolak penyedia. Periksa status sebelum membuat pesanan lain."),
        Failure::Unknown=>(502,"ADDON_UNKNOWN".to_string(),"Status belum dapat dipastikan. Periksa atau ulangi permintaan yang sama, jangan membuat pesanan baru."),
    };
    super::error(status,&code,message)
}
// Local, read-only snapshot. Never call provider writes or expose credentials.
pub(crate) async fn recorded_orders(db:&worker::D1Database,booking_id:&str)->worker::Result<Vec<Value>>{
    #[derive(Deserialize)] struct SchemaRow { name:String }
    let exists=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rental_addon_orders'").first::<SchemaRow>(None).await?;
    if !exists.is_some_and(|r|r.name=="rental_addon_orders"){return Ok(Vec::new());}
    let rows=db.prepare("SELECT * FROM rental_addon_orders WHERE booking_id=?1 ORDER BY provider")
        .bind(&[super::d1val(booking_id)])?.all().await?.results::<Order>()?;
    let mut public=Vec::new();
    for row in rows{
        let offer:Offer=serde_json::from_str(&row.offer_json).map_err(|_|worker::Error::RustError("Invalid add-on journal snapshot".into()))?;
        public.push(json!({"provider":row.provider,"state":row.state,"paymentState":row.payment_state,
            "voucherCode":row.voucher_code,"name":offer.name,"startDate":offer.selection.start,
            "endDate":offer.selection.end,"quantity":offer.selection.quantity,"totalPrice":offer.total_price,
            "currency":"IDR","simulation":true}));
    }
    Ok(public)
}
pub(crate) fn configured_partners(env:&Env,host:&str)->Vec<&'static str>{
    [Partner::Hotel,Partner::Wisata].into_iter().filter(|p|Client::new(env,*p,host).is_ok()).map(Partner::name).collect()
}
pub(crate) fn booking_response(mut data:Value,env:&Env,host:&str,status:u16)->worker::Result<worker::Response>{
    let enabled=configured_partners(env,host);
    if !enabled.is_empty(){data["directBookingProviders"]=json!(enabled);}
    if origin_enabled(env){data["originCheckout"]=json!(true);}
    super::json_status(&data,status)
}
pub(crate) async fn route(req:&Request,env:&Env,booking_id:&str,token:&str,body:&[u8])->worker::Result<worker::Response>{
    let url=req.url()?;
    if req.headers().get("Origin")?.as_deref()!=Some(url.origin().ascii_serialization().as_str()){
        return super::error(403,"INVALID_ORIGIN","Permintaan harus dari situs JogjaTrans.");
    }
    let input:DirectInput=match serde_json::from_slice(body){Ok(v)=>v,Err(_)=>return reply_error(Failure::InvalidInput)};
    let host=url.host_str().unwrap_or_default();
    let client=match Client::new(env,input.provider,host){Ok(v)=>v,Err(e)=>return reply_error(e)};
    let db=env.d1("DB")?;
    let row=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 AND access_token=?2")
        .bind(&[super::d1val(booking_id),super::d1val(token)])?.first::<super::RentalBookingRow>(None).await?;
    let Some(row)=row else{return super::error(404,"NOT_FOUND","Booking atau kode akses tidak cocok.");};
    if row.status=="cancelled"&&matches!(input.direct_action.as_str(),"offers"|"hold"|"confirm"){
        return super::error(409,"CANCELLED","Rental telah dibatalkan.");
    }
    let journal=Journal::new(&db);
    let result:Outcome<Value>=async {
        if (origin_enabled(env)||origin_exists(&db,booking_id).await.map_err(|_|Failure::Unknown)?) && matches!(input.direct_action.as_str(),"hold"|"confirm"|"release"){return Err(Failure::Rejected(409,"USE_ORIGIN_CHECKOUT".into()));}
        match input.direct_action.as_str() {
            "capabilities"=>{let cap=client.request(Method::Get,"/capabilities",&[],None,None).await?;ready(input.provider,&cap)?;if origin_enabled(env)&&(cap["paymentSupported"]!=true||cap["paymentMode"]!="simulated"){return Err(Failure::NotReady);} Ok(json!({"ready":true}))},
            "offers"=>{
                // An open or terminal order is never silently replaced by new offers.
                if let Some(old)=journal.find(booking_id,token,input.provider).await?{
                    return Ok(json!({"order":order_public(&old)?,"offers":[]}));
                }
                let city=super::region(input.region.as_deref().ok_or(Failure::InvalidInput)?).ok_or(Failure::InvalidInput)?;
                let selection=Selection{start:input.start_date.clone().ok_or(Failure::InvalidInput)?,
                    end:input.end_date.clone().ok_or(Failure::InvalidInput)?,
                    region:super::region_concept_id(city).ok_or(Failure::InvalidInput)?.into(),
                    quantity:input.quantity.unwrap_or(1)};
                let offers=client.offers(&selection).await?;
                Ok(json!({"offers":journal.cache_offers(booking_id,&offers).await?}))
            },
            "hold"=>{
                if input.consent!=Some(true){return Err(Failure::Rejected(400,"CONSENT_REQUIRED".into()));}
                let offer=journal.selected(booking_id,token,input.provider,input.offer_key.as_deref().ok_or(Failure::InvalidInput)?).await?;
                let order=journal.reserve_hold(&client,booking_id,token,&offer,&row.customer_name,Some(&row.customer_phone),input.email.as_deref(),true).await?;
                Ok(json!({"order":order_public(&order)?}))
            },
            "confirm"|"release"=>{
                let order=journal.finish(&client,booking_id,token,input.direct_action=="confirm").await?;
                Ok(json!({"order":order_public(&order)?}))
            },
            "status"=>{
                let Some(order)=journal.find(booking_id,token,input.provider).await? else{return Ok(json!({"order":null}));};
                if order.state=="creating"||matches!(order.state.as_str(),"reserved"|"cancelled"|"expired"|"rejected"){
                    return Ok(json!({"order":order_public(&order)?}));
                }
                let order=journal.reconcile(&client,booking_id,token).await?;
                Ok(json!({"order":order_public(&order)?}))
            },
            _=>Err(Failure::InvalidInput)
        }
    }.await;
    match result{Ok(v)=>worker::Response::from_json(&v),Err(e)=>reply_error(e)}
}

include!("origin_checkout.rs");

#[cfg(test)]
mod tests {
    use super::*;
    fn selection(p:Partner)->Selection { Selection{start:"2027-01-01".into(),end:(if p==Partner::Hotel{"2027-01-02"}else{"2027-01-01"}).into(),region:"diy:kabupaten-sleman".into(),quantity:1} }
    fn sample(p:Partner)->Offer { let q=selection(p); Offer::read(p,&json!({"provider":p.name(),"entityType":p.entity(),"offerId":"signed-offer","resourceId":"resource-1","name":"Fixture offer","period":{"startDate":q.start,"endDate":q.end},"regionId":q.region,"quantity":1,"remaining":2,"currency":"IDR","priceType":"SIMULATED","simulation":true,"totalPrice":50000,"expiresAt":"2027-01-01T00:05:00Z"}),&q).unwrap() }
    #[test] fn environment_isolation() {
        let stage="jogjatrans-interop-02.jogjawisata.workers.dev";
        assert_eq!(selected_origin(Partner::Hotel,stage,HOTEL_STAGE),Ok(HOTEL_STAGE));
        assert_eq!(selected_origin(Partner::Hotel,stage,HOTEL_PROD),Err(Failure::Disabled));
        assert_eq!(selected_origin(Partner::Wisata,stage,WISATA_STAGE),Ok(WISATA_STAGE));
        assert_eq!(selected_origin(Partner::Wisata,"jogjatrans-service.jogjawisata.workers.dev",WISATA_STAGE),Err(Failure::Disabled));
        assert_eq!(selected_origin(Partner::Wisata,stage,WISATA_PROD),Err(Failure::Disabled));
        assert_eq!(selected_origin(Partner::Hotel,"other.example",HOTEL_PROD),Err(Failure::Disabled));
    }
    #[test]
    fn consumer_accepts_supported_versions_only_with_durable_holds() {
        for partner in [Partner::Hotel, Partner::Wisata] {
            let mut cap = json!({
                "provider": partner.name(), "entityTypes": [partner.entity()],
                "holds": true, "holdTtlMinutes": 15, "endDateExclusive": true
            });
            for version in ["0.2.0", "0.3.0"] {
                cap["contract"] = json!(version);
                cap["durableStorage"] = json!(true);
                assert_eq!(ready(partner, &cap), Ok(()));
                cap["durableStorage"] = json!(false);
                assert_eq!(ready(partner, &cap), Err(Failure::NotReady));
            }
            cap["durableStorage"] = json!(true);
            for unsupported in [Value::Null, json!("0.3"), json!("0.4.0"), json!(3)] {
                cap["contract"] = unsupported;
                assert_eq!(ready(partner, &cap), Err(Failure::NotReady));
            }
        }
    }
    #[test] fn date_semantics_and_consent() {
        for p in [Partner::Hotel,Partner::Wisata] {
            assert_eq!(selection(p).validate(p),Ok(()));
            let o=sample(p);
            assert_eq!(hold_body(&o,"JT-1","Fixture",Some("0800000000"),Some("fixture@example.invalid"),false),Err(Failure::InvalidInput));
            let b=hold_body(&o,"JT-1","Fixture",Some("0800000000"),Some("fixture@example.invalid"),true).unwrap();
            assert_eq!(b["externalRef"],"JT-1");
            if p==Partner::Hotel { assert!(b["customer"].get("email").is_none()); } else { assert_eq!(b["customer"]["email"],"fixture@example.invalid"); assert!(b["customer"].get("phone").is_none()); assert_eq!(hold_body(&o,"JT-1","Fixture",Some("0800000000"),None,true),Err(Failure::InvalidInput)); }
            assert_eq!(hold_body(&o,&"x".repeat(65),"Fixture",Some("0800000000"),Some("fixture@example.invalid"),true),Err(Failure::InvalidInput));
        }
        let mut q=selection(Partner::Hotel);q.end=q.start.clone();
        assert_eq!(q.validate(Partner::Hotel),Err(Failure::InvalidInput));
    }
    #[test] fn stable_reference_and_recovery_intent() {
        let r=order_reference("RT-test-rental");
        assert_eq!(r.len(),35);
        assert_eq!(r,order_reference("RT-test-rental"));
        assert_ne!(order_key(&r,"hotel","hold"),order_key(&r,"wisata","hold"));
        assert_ne!(order_key(&r,"hotel","confirm"),order_key(&r,"hotel","release"));
        assert_eq!(state_from_snapshot("confirming","awaiting_payment"),Ok("confirming"));
        assert_eq!(state_from_snapshot("releasing","awaiting_payment"),Ok("releasing"));
        assert_eq!(state_from_snapshot("confirming","reserved"),Ok("reserved"));
        assert_eq!(state_from_snapshot("reserved","cancelled"),Err(Failure::Unknown));
    }
    #[test] fn error_classification() {
        assert_eq!(response(422,json!({"code":"INVALID_OFFER"})),Err(Failure::Rejected(422,"INVALID_OFFER".into())));
        assert_eq!(response(503,json!({"code":"INTEROP_NOT_CONFIGURED"})),Err(Failure::Rejected(503,"INTEROP_NOT_CONFIGURED".into())));
        assert_eq!(response(409,json!({"code":"NEW_CODE"})),Err(Failure::Unknown));
        assert_eq!(response(504,json!({"code":"NOT_AVAILABLE"})),Err(Failure::Unknown));
        assert_eq!(response(302,json!({})),Err(Failure::Unknown));
        assert!(definitely_no_hold(422,"INVALID_OFFER"));
        assert!(!definitely_no_hold(409,"IDEMPOTENCY_CONFLICT"));
        assert!(!definitely_no_hold(503,"INTEROP_NOT_CONFIGURED"));
    }
    #[test] fn rejects_mismatched_snapshot_and_missing_voucher() {
        for p in [Partner::Hotel,Partner::Wisata] {
            let o=sample(p);
            let mut d=json!({"provider":p.name(),"entityType":p.entity(),"holdId":"hold-1","externalRef":"JT-1","offerId":o.id,"resourceId":o.resource_id,"quantity":1,"startDate":o.selection.start,"endDate":o.selection.end,"totalPrice":50000,"currency":"IDR","simulation":true,"expiresAt":"2027-01-01T00:15:00Z","reservationState":"awaiting_payment"});
            assert!(snapshot(p,d.clone(),Some("hold-1"),"JT-1",&o).is_ok());
            assert_eq!(snapshot(p,d.clone(),Some("hold-2"),"JT-1",&o),Err(Failure::Unknown));
            d["reservationState"]=json!("reserved");
            assert_eq!(snapshot(p,d.clone(),Some("hold-1"),"JT-1",&o),Err(Failure::Unknown));
            d["voucher"]=if p==Partner::Hotel {
                json!({"code":"fixture-voucher","roomId":o.resource_id,"totalPrice":50000,"currency":"IDR"})
            } else {
                d["expiresAt"]=Value::Null;
                json!({"code":"fixture-voucher","visitDate":o.selection.start,"quantity":1,"totalPrice":50000,"currency":"IDR"})
            };
            assert!(snapshot(p,d.clone(),Some("hold-1"),"JT-1",&o).is_ok());
            d["totalPrice"]=json!(51000);
            assert_eq!(snapshot(p,d,Some("hold-1"),"JT-1",&o),Err(Failure::Unknown));
        }
    }
}

fn valid_trace_correlation(v:&str)->bool{v.starts_with("TRN-")&&(8..=56).contains(&v.len())&&v.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')}
fn origin_traceparent(c:&str,span:&str)->String{
 let h=digest(&format!("interop-trace-v1:{c}"));let trace=&h[..32];
 let trace=if trace.bytes().all(|b|b==b'0'){"00000000000000000000000000000001"}else{trace};
 let span=if span.bytes().all(|b|b==b'0'){"0000000000000001"}else{span};
 format!("00-{trace}-{span}-01")
}
#[cfg(test)]
#[test]
fn traceparent_uses_stable_root_and_distinct_spans(){
 let a=origin_traceparent("TRN-RT-TEST","1234567890abcdef");let b=origin_traceparent("TRN-RT-TEST","abcdef1234567890");
 assert_eq!(a.len(),55);assert_eq!(&a[3..35],&b[3..35]);assert_ne!(&a[36..52],&b[36..52]);assert!(valid_trace_correlation("TRN-RT-TEST"));assert!(!valid_trace_correlation("TRN-private_email@example.com"));
}
