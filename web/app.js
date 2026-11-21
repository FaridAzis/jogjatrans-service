'use strict';
const $=q=>document.querySelector(q);
const currency=n=>'Rp'+Number(n).toLocaleString('id-ID');
const show=(id,yes)=>$(id).hidden=!yes;
const params={};
let options=[];let selected=null;let key=null;
async function api(path,opts={}){const r=await fetch(path,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});const v=await r.json();if(!r.ok)throw Error(v.message||'Permintaan gagal');return v;}
async function init(){const v=await api('/api/v1/regions');const opts=v.regions.map(x=>`<option value="${x}">${x}</option>`).join('');$('#origin').innerHTML=opts;$('#destination').innerHTML=opts;$('#origin').value='Kota Yogyakarta';$('#destination').value='Sleman';const now=new Date();const local=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);$('#date').min=local;$('#date').value=local;}
$('#search').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);Object.assign(params,Object.fromEntries(f.entries()));$('#searchInfo').textContent='Mencari pilihan…';show('#bookingPanel',false);show('#success',false);try{const u=new URLSearchParams(params);const v=await api('/api/v1/transport/options?'+u);options=v.options;const out=$('#results');out.innerHTML='';const grid=document.createElement('div');grid.className='cards';options.forEach(o=>{const card=document.createElement('article');card.className='option';const title=document.createElement('h3');title.textContent=o.name;const desc=document.createElement('p');desc.textContent=o.description;const fare=document.createElement('div');fare.className='price';fare.textContent=currency(o.price);const remaining=document.createElement('p');remaining.textContent=o.available?'Kuota simulasi tersedia':'Tidak tersedia untuk jumlah penumpang ini';const btn=document.createElement('button');btn.textContent=o.available?'Pilih kendaraan':'Tidak tersedia';btn.disabled=!o.available;btn.onclick=()=>{selected=o;key=crypto.randomUUID();$('#selection').textContent=`${o.name} · ${o.origin} → ${o.destination} · ${o.travelDate} · ${o.passengers} penumpang · ${currency(o.price)} (simulasi)`;show('#bookingPanel',true);show('#success',false);$('#bookingInfo').textContent='';$('#bookingPanel').scrollIntoView({behavior:'smooth'});};card.append(title,desc,fare,remaining,btn);grid.append(card)});out.append(grid);$('#searchInfo').textContent=options.length+' jenis kendaraan ditemukan. Harga hanya simulasi.';}catch(err){$('#searchInfo').textContent=err.message;$('#results').textContent='';}};
$('#booking').onsubmit=async e=>{e.preventDefault();if(!selected||!key)return;const name=$('#customerName').value.trim();if(name.length<2){$('#bookingInfo').textContent='Masukkan nama pemesan.';return}const btn=e.currentTarget.querySelector('button');btn.disabled=true;$('#bookingInfo').textContent='Mencatat rencana…';try{const result=await api('/api/v1/transport/bookings',{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify({optionId:selected.id,origin:selected.origin,destination:selected.destination,travelDate:selected.travelDate,passengers:selected.passengers,customerName:name})});show('#success',true);$('#success').innerHTML='';const h=document.createElement('h2');h.textContent='Rencana transportasi berhasil dicatat';const info=document.createElement('div');info.className='details';const a=document.createElement('p');a.textContent='Kode booking: '+result.bookingId;const b=document.createElement('p');b.textContent='Kode akses privat: '+result.accessToken;const c=document.createElement('p');c.textContent='Total tarif simulasi: '+currency(result.totalPrice);const d=document.createElement('p');d.textContent='Ini pencatatan untuk demonstrasi, bukan tiket operator atau konfirmasi pembayaran.';info.append(a,b,c,d);$('#success').append(h,info);$('#bookingInfo').textContent='Berhasil. Simpan kode booking dan kode akses.';$('#success').scrollIntoView({behavior:'smooth'});}catch(err){$('#bookingInfo').textContent=err.message;}finally{btn.disabled=false;}};
init().catch(err=>{$('#searchInfo').textContent='Gagal memuat wilayah: '+err.message});

// Dua integrasi langsung: backend Go mengambil katalog Hotel dan Wisata melalui REST API.
let partnerHotels=[];
let partnerDestinations=[];
let hotelRequest=0;
let wisataRequest=0;
function fillPartnerSelect(el,items,value,label){
  el.innerHTML='';
  const initial=document.createElement('option');initial.value='';initial.textContent=label;el.append(initial);
  items.forEach(x=>{const option=document.createElement('option');option.value=String(value(x));option.textContent=String(x.name);el.append(option)});
  el.disabled=!items.length;
}
function partnerState(){
 const hotel=partnerHotels.find(h=>h.hotelId===$('#partnerHotel').value);
 const wisata=partnerDestinations.find(w=>String(w.destinationId)===$('#partnerWisata').value);
 $('#usePartnerRoute').disabled=!(hotel&&wisata);
}
async function loadPartnerHotels(){
 const n=++hotelRequest;
 const region=$('#hotelRegion').value;
 $('#partnerHotel').disabled=true;$('#partnerHotel').innerHTML='<option>Memuat hotel dari JogjaStay…</option>';
 $('#partnerInfo').textContent='Menghubungi API JogjaStay…';
 try {
  const data=await api('/api/v1/integrations/hotels?city='+encodeURIComponent(region));
  if(n!==hotelRequest)return;
  partnerHotels=data.hotels||[];
  fillPartnerSelect($('#partnerHotel'),partnerHotels,h=>h.hotelId,'Pilih hotel');
  $('#partnerInfo').textContent=`${partnerHotels.length} hotel dari JogjaStay berhasil dimuat langsung melalui API.`;
 }catch(e){
  if(n!==hotelRequest)return;
  partnerHotels=[];$('#partnerHotel').innerHTML='<option>Hotel belum tersedia</option>';
  $('#partnerInfo').textContent='JogjaStay belum dapat dihubungi. Pencarian transport manual tetap tersedia.';
 }
 partnerState();
}
async function loadPartnerWisata(){
 const n=++wisataRequest;
 const region=$('#wisataRegion').value;
 $('#partnerWisata').disabled=true;$('#partnerWisata').innerHTML='<option>Memuat destinasi Wisata Jogja…</option>';
 try {
  const data=await api('/api/v1/integrations/wisata?region='+encodeURIComponent(region));
  if(n!==wisataRequest)return;
  partnerDestinations=data.destinations||[];
  fillPartnerSelect($('#partnerWisata'),partnerDestinations,w=>w.destinationId,'Pilih destinasi');
  if(partnerDestinations.length)$('#partnerInfo').textContent=`${partnerDestinations.length} destinasi dari Wisata Jogja tersedia. Pilih hotel dan destinasi.`;
  else $('#partnerInfo').textContent='Belum ada destinasi di wilayah pilihan. Transport manual tetap bisa digunakan.';
 }catch(e){
  if(n!==wisataRequest)return;
  partnerDestinations=[];$('#partnerWisata').innerHTML='<option>Wisata belum tersedia</option>';
  $('#partnerInfo').textContent='Wisata Jogja belum dapat dihubungi. Pencarian transport manual tetap tersedia.';
 }
 partnerState();
}
async function setupPartners(){
 const regions=await api('/api/v1/regions');
 for(const el of [$('#hotelRegion'),$('#wisataRegion')]){
   el.innerHTML='';
   for(const city of regions.regions){const opt=document.createElement('option');opt.value=city;opt.textContent=city;el.append(opt)}
   el.value='Sleman';
 }
 $('#hotelRegion').addEventListener('change',loadPartnerHotels);
 $('#wisataRegion').addEventListener('change',loadPartnerWisata);
 $('#partnerHotel').addEventListener('change',partnerState);
 $('#partnerWisata').addEventListener('change',partnerState);
 $('#usePartnerRoute').addEventListener('click',()=>{
   const hotel=partnerHotels.find(x=>x.hotelId===$('#partnerHotel').value);
   const wisata=partnerDestinations.find(x=>String(x.destinationId)===$('#partnerWisata').value);
   if(!hotel||!wisata)return;
   $('#origin').value=hotel.city;
   $('#destination').value=wisata.city;
   $('#searchInfo').textContent=`Rute disiapkan: ${hotel.name} (${hotel.city}) → ${wisata.name} (${wisata.city}). Lanjut klik Cari kendaraan.`;
   $('#searchPanel').scrollIntoView({behavior:'smooth'});
 });
 await Promise.all([loadPartnerHotels(),loadPartnerWisata()]);
}
setupPartners().catch(()=>{$('#partnerInfo').textContent='Integrasi belum dapat dimuat. Gunakan pencarian transport manual.'});

// Lookup reservasi privat, sama pola kode booking + kode akses di JogjaStay.
$('#bookingLookup').addEventListener('submit',async e=>{
 e.preventDefault();
 const id=$('#lookupBookingId').value.trim();
 const token=$('#lookupToken').value.trim();
 $('#lookupResult').textContent='Memeriksa booking…';
 if(!/^TR-[A-Z0-9]+$/.test(id)||token.length<10){$('#lookupResult').textContent='Periksa format kode booking dan kode akses.';return;}
 try{
  const b=await api('/api/v1/transport/bookings/'+encodeURIComponent(id),{headers:{'X-Booking-Token':token}});
  $('#lookupResult').textContent=`Booking ${b.bookingId} · ${b.origin} → ${b.destination} · ${b.travelDate} · ${b.passengers} penumpang · ${currency(b.totalPrice)} (simulasi) · Status: ${b.status}`;
 }catch(err){$('#lookupResult').textContent='Booking tidak ditemukan atau kode akses salah.';}
});
