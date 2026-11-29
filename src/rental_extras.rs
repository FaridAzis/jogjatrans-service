// This journal records rental add-on interests and the payment choice at pickup.
// A partner handoff opens the chosen resource for the customer to complete there.
// Kept separate from legacy booking tables to preserve historical reservations.
fn rental_payment_method_valid(m:&str)->bool{
    matches!(m,"cash_on_pickup"|"transfer_on_pickup"|"qris_on_pickup")
}
#[derive(Deserialize)]
struct RentalOptionsRow{
    payment_method:String,
    payment_status:String,
    paid_at:Option<String>,
    paid_by:Option<String>,
    addon_region:Option<String>,
    addon_hotel_id:Option<String>,
    addon_hotel_name:Option<String>,
    addon_wisata:String,
}
async fn rental_options_row(db:&D1Database,id:&str)->Result<Option<RentalOptionsRow>>{
    db.prepare("SELECT payment_method,payment_status,paid_at,paid_by,addon_region,addon_hotel_id,addon_hotel_name,addon_wisata FROM rental_booking_options WHERE booking_id=?1 LIMIT 1")
      .bind(&[d1val(id)])?.first::<RentalOptionsRow>(None).await
}
async fn ensure_rental_payment(db:&D1Database,id:&str,method:&str)->Result<()>{
    db.prepare("INSERT INTO rental_booking_options(booking_id,payment_method,updated_at) VALUES(?1,?2,?3) ON CONFLICT(booking_id) DO NOTHING")
      .bind(&[d1val(id),d1val(method),d1val(&now_iso())])?.run().await?;
    Ok(())
}
async fn rental_booking_public(db:&D1Database,row:&RentalBookingRow,include_token:bool)->Result<Value>{
    let mut value=rental_booking_value(row,include_token);
    if let Some(o)=rental_options_row(db,&row.booking_id).await?{
        value["paymentMethod"]=json!(o.payment_method);
        value["paymentState"]=json!(o.payment_status);
        value["paymentVerifiedAt"]=json!(o.paid_at);
        value["paymentChannel"]=json!(if o.payment_status=="paid"&&o.paid_by.as_deref().is_some_and(|s|s.starts_with("interop:")){"partner_simulated"}else if o.payment_status=="paid"&&o.paid_by.as_deref()==Some("customer_simulated:v1"){"customer_simulated"}else{"pickup"});
        value["addonInterests"]=json!({"region":o.addon_region,"hotelId":o.addon_hotel_id,
            "hotelName":o.addon_hotel_name,
            "wisata":serde_json::from_str::<Value>(&o.addon_wisata).unwrap_or(json!([]))});
    }else{
        // Existing rental without a payment row has no verified payment; never report paid.
        value["paymentState"]=json!("unpaid");
        value["paymentMethod"]=Value::Null;
        value["addonInterests"]=json!({"region":null,"hotelId":null,"hotelName":null,"wisata":[]});
    }
    Ok(value)
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RentalOptionsInput{
    region:String,
    hotel_id:Option<String>,
    wisata_ids:Vec<i64>,
    payment_method:String,
}
async fn rental_save_options(mut req:Request,env:Env,id:&str)->Result<Response>{
    if !id.starts_with("RT-")||id.len()<10||id.len()>30{
        return error(404,"NOT_FOUND","Reservasi tidak ditemukan.");
    }
    let token=req.headers().get("X-Booking-Token")?.unwrap_or_default();
    if token.len()<10{return error(401,"TOKEN_REQUIRED","Kode akses diperlukan.");}
    if req.headers().get("Content-Type")?.map(|v|!v.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");
    }
    let body=req.bytes().await?;
    if body.len()>2048{return error(413,"TOO_LARGE","Pilihan terlalu panjang.");}
    if serde_json::from_slice::<Value>(&body).ok().is_some_and(|v|v.get("directAction").is_some()){
        return addon_interop::route(&req,&env,id,&token,&body).await;
    }
    let Ok(input)=serde_json::from_slice::<RentalOptionsInput>(&body) else {
        return error(400,"BAD_JSON","Pilihan tambahan tidak valid.");
    };
    if !rental_payment_method_valid(&input.payment_method){
        return error(400,"INVALID_PAYMENT_METHOD","Pilih metode pembayaran yang tersedia.");
    }
    if input.wisata_ids.len()>3||input.wisata_ids.iter().any(|id|*id<=0)||
        input.wisata_ids.iter().enumerate().any(|(i,id)|input.wisata_ids[..i].contains(id)){
        return error(400,"INVALID_ADDON","Maksimal tiga destinasi berbeda.");
    }
    let hotel_id=input.hotel_id.as_deref();
    if hotel_id.is_some_and(|x|x.is_empty()||x.len()>128){
        return error(400,"INVALID_ADDON","ID hotel tidak valid.");
    }
    let selected_city=if input.region.trim().is_empty()&&hotel_id.is_none()&&input.wisata_ids.is_empty(){
        None
    }else{
        let Some(city)=region(&input.region) else{return error(400,"INVALID_REGION","Pilih wilayah tujuan DIY.");};
        Some(city)
    };
    let db=env.d1("DB")?;
    let booking=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 AND access_token=?2 LIMIT 1")
       .bind(&[d1val(id),d1val(&token)])?.first::<RentalBookingRow>(None).await?;
    let Some(booking)=booking else {return error(404,"NOT_FOUND","Booking atau kode akses tidak cocok.");};
    if booking.status=="cancelled"{return error(409,"CANCELLED","Booking sudah dibatalkan.");}
    if rental_options_row(&db,id).await?.is_some_and(|x|x.payment_status=="paid"){
        return error(409,"PAYMENT_LOCKED","Pembayaran sudah diverifikasi; perubahan dikunci.");
    }
    let mut hotel_name:Option<String>=None;
    if let Some(hid)=hotel_id{
        let city=selected_city.unwrap_or_default();
        let resp=partner_json(&env,"HOTEL_API_BASE_URL",HOTEL_DEFAULT,"/api/v1/hotels",&[("city",city)]).await;
        let Ok(catalog)=resp else{return error(502,"HOTEL_UNAVAILABLE","Katalog JogjaStay tidak tersedia.");};
        let Some(items)=catalog.as_array() else{return error(502,"HOTEL_BAD_RESPONSE","Katalog Hotel tidak valid.");};
        hotel_name=items.iter()
           .find(|h|h.get("hotelId").and_then(Value::as_str)==Some(hid)&&h.get("city").and_then(Value::as_str).and_then(region)==Some(city))
           .and_then(|h|h.get("name").and_then(Value::as_str))
           .filter(|n|!n.is_empty()&&n.len()<=180).map(str::to_string);
        if hotel_name.is_none(){return error(422,"HOTEL_NOT_FOUND","Hotel tidak cocok dengan wilayah tujuan.");}
    }
    let mut attractions=Vec::<Value>::new();
    if !input.wisata_ids.is_empty(){
        let city=selected_city.unwrap_or_default();let slug=region_slug(city);
        let resp=partner_json(&env,"WISATA_API_BASE_URL",WISATA_DEFAULT,"/api/v1/destinations",&[("region",slug),("limit","40")]).await;
        let Ok(catalog)=resp else{return error(502,"WISATA_UNAVAILABLE","Katalog wisata tidak tersedia.");};
        let Some(items)=catalog.as_array() else{return error(502,"WISATA_BAD_RESPONSE","Katalog wisata tidak valid.");};
        for wid in &input.wisata_ids{
            let name=items.iter()
                .find(|w|w.get("id").and_then(Value::as_i64)==Some(*wid)&&w.get("region").and_then(Value::as_str)==Some(slug))
                .and_then(|w|w.get("name").and_then(Value::as_str))
                .filter(|n|!n.is_empty()&&n.len()<=180);
            let Some(name)=name else{return error(422,"WISATA_NOT_FOUND","Destinasi tidak ditemukan pada wilayah tujuan.");};
            attractions.push(json!({"id":wid,"name":name}));
        }
    }
    let attraction_json=serde_json::to_string(&attractions).unwrap_or_else(|_|"[]".to_string());
    db.prepare("INSERT INTO rental_booking_options(booking_id,payment_method,addon_region,addon_hotel_id,addon_hotel_name,addon_wisata,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(booking_id) DO UPDATE SET payment_method=excluded.payment_method,addon_region=excluded.addon_region,addon_hotel_id=excluded.addon_hotel_id,addon_hotel_name=excluded.addon_hotel_name,addon_wisata=excluded.addon_wisata,updated_at=excluded.updated_at WHERE rental_booking_options.payment_status='unpaid'")
      .bind(&[d1val(id),d1val(&input.payment_method),
          selected_city.map(d1val).unwrap_or(JsValue::NULL),
          hotel_id.map(d1val).unwrap_or(JsValue::NULL),
          hotel_name.as_deref().map(d1val).unwrap_or(JsValue::NULL),
          d1val(&attraction_json),d1val(&now_iso())])?.run().await?;
    if rental_options_row(&db,id).await?.is_some_and(|x|x.payment_status=="paid"){
        return error(409,"PAYMENT_LOCKED","Pembayaran sudah diverifikasi; pilihan tidak diubah.");
    }
    Response::from_json(&rental_booking_public(&db,&booking,false).await?)
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct StaffPaidInput{status:String}
async fn staff_mark_paid(mut req:Request,env:Env,id:&str)->Result<Response>{
    if !id.starts_with("RT-")||id.len()>30||id.len()<10 {
        return error(404,"NOT_FOUND","Booking tidak ditemukan.");
    }
    let Some(token)=staff_token(&req)? else {return error(401,"UNAUTHORIZED","Masuk sebagai staf.");};
    let db=env.d1("DB")?;
    let Some(username)=staff_authorized(&db,&token).await? else {return error(401,"UNAUTHORIZED","Sesi staf tidak berlaku.");};
    if req.headers().get("Origin")?.unwrap_or_default()!=req.url()?.origin().ascii_serialization(){
        return error(403,"INVALID_ORIGIN","Permintaan harus dari situs JogjaTrans.");
    }
    if req.headers().get("Content-Type")?.map(|x|!x.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");
    }
    let body=req.bytes().await?;
    if body.len()>256{return error(413,"TOO_LARGE","Permintaan terlalu panjang.");}
    let Ok(input)=serde_json::from_slice::<StaffPaidInput>(&body) else {
        return error(400,"BAD_JSON","Status pembayaran tidak valid.");
    };
    if input.status!="paid"{return error(400,"INVALID_PAYMENT_STATUS","Status yang diizinkan hanya paid setelah dana diterima.");}
    let stamp=now_iso();
    db.prepare("UPDATE rental_booking_options SET payment_status='paid',paid_at=?2,paid_by=?3,updated_at=?2 WHERE booking_id=?1 AND payment_status='unpaid' AND EXISTS(SELECT 1 FROM rental_bookings WHERE booking_id=?1 AND status='confirmed')")
      .bind(&[d1val(id),d1val(&stamp),d1val(&username)])?.run().await?;
    let row=rental_options_row(&db,id).await?;
    match row{
        Some(x) if x.payment_status=="paid"=>Response::from_json(&json!({"bookingId":id,"paymentState":"paid","verifiedAt":x.paid_at})),
        Some(_)=>error(409,"PAYMENT_NOT_READY","Konfirmasi reservasi dan verifikasi penerimaan dana terlebih dahulu."),
        None=>error(404,"PAYMENT_NOT_FOUND","Metode pembayaran belum tercatat.")
    }
}


// Separate, opt-in customer simulation. Existing onsite and partner payments remain intact.
fn customer_simulated_payment_enabled(env:&Env)->bool{
    env.var("RENTAL_SIMULATED_PAYMENT_ENABLED").ok().is_some_and(|v|v.to_string()=="true")
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct CustomerSimulatedPayment { amount:i64, consent:bool }
async fn rental_simulated_payment(mut req:Request,env:Env,id:&str)->Result<Response>{
    if !customer_simulated_payment_enabled(&env){return error(503,"PAYMENT_NOT_CONFIGURED","Pembayaran simulasi belum diaktifkan.");}
    if req.headers().get("Origin")?.unwrap_or_default()!=req.url()?.origin().ascii_serialization(){
        return error(403,"INVALID_ORIGIN","Permintaan harus dari situs JogjaTrans.");
    }
    let token=req.headers().get("X-Booking-Token")?.unwrap_or_default();
    if token.len()<10{return error(401,"TOKEN_REQUIRED","Kode akses diperlukan.");}
    if req.headers().get("Content-Type")?.map(|v|!v.to_ascii_lowercase().starts_with("application/json")).unwrap_or(true){
        return error(415,"UNSUPPORTED_MEDIA_TYPE","Gunakan JSON.");
    }
    let body=req.bytes().await?;
    if body.len()>256{return error(413,"TOO_LARGE","Permintaan terlalu panjang.");}
    let Ok(input)=serde_json::from_slice::<CustomerSimulatedPayment>(&body) else{return error(400,"BAD_JSON","Format pembayaran tidak valid.");};
    if !input.consent{return error(400,"CONSENT_REQUIRED","Setujui simulasi pembayaran terlebih dahulu.");}
    let db=env.d1("DB")?;
    let row=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 AND access_token=?2")
        .bind(&[d1val(id),d1val(&token)])?.first::<RentalBookingRow>(None).await?;
    let Some(row)=row else{return error(404,"NOT_FOUND","Booking atau kode akses tidak cocok.");};
    if input.amount!=row.total_price||input.amount<0{return error(409,"PRICE_CHANGED","Nominal tidak sesuai dengan reservasi.");}
    // The conditional update is atomic, scoped to the same booking and excludes all partner holds.
    // Repeated requests cannot mark a second payment or overwrite a staff/partner payment.
    let stamp=now_iso();
    db.prepare("UPDATE rental_booking_options SET payment_status='paid',paid_at=?2,paid_by='customer_simulated:v1',updated_at=?2 WHERE booking_id=?1 AND payment_status='unpaid' AND EXISTS(SELECT 1 FROM rental_bookings WHERE booking_id=?1 AND access_token=?3 AND total_price=?4 AND status IN ('recorded','contacted','confirmed') AND end_date>=date('now')) AND NOT EXISTS(SELECT 1 FROM interop_holds WHERE booking_id=?1)")
        .bind(&[d1val(id),d1val(&stamp),d1val(&token),d1num(input.amount)])?.run().await?;
    let current=db.prepare("SELECT * FROM rental_bookings WHERE booking_id=?1 AND access_token=?2")
        .bind(&[d1val(id),d1val(&token)])?.first::<RentalBookingRow>(None).await?;
    let Some(current)=current else{return error(404,"NOT_FOUND","Reservasi tidak ditemukan.");};
    let options=rental_options_row(&db,id).await?;
    if current.status=="cancelled"||!options.is_some_and(|o|o.payment_status=="paid"&&o.paid_by.as_deref()==Some("customer_simulated:v1")){
        return error(409,"PAYMENT_NOT_READY","Reservasi tidak dapat dibayar melalui simulasi ini.");
    }
    Response::from_json(&rental_booking_public(&db,&current,false).await?)
}
