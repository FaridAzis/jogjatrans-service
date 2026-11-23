/* JogjaTrans V2 — frontend tanpa framework. Backend tetap Rust + D1. */
'use strict';
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const main = $('#main');
  const money = value => 'Rp' + Number(value || 0).toLocaleString('id-ID');
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const localDate = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10);
  const dayOffset = n => {const d = new Date();d.setDate(d.getDate()+n);return localDate(d)};
  const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  const query = new URLSearchParams(location.search);
  const startInit = validDate(query.get('startDate')) ? query.get('startDate') : dayOffset(1);
  const endInit = validDate(query.get('endDate')) ? query.get('endDate') : dayOffset(2);
  const CAT = {matic:'Matic Harian',maxi:'Maxi Scooter',retro:'Retro & Premium','city-car':'City Car',hatchback:'Hatchback',sedan:'Sedan',mpv:'MPV Keluarga',suv:'SUV',premium:'Premium',van:'Van & Rombongan'};
  const STATUS_LABEL={recorded:"Menunggu verifikasi",contacted:"Sedang dikonfirmasi",confirmed:"Dikonfirmasi admin",cancelled:"Dibatalkan"};
  const CATEGORY = {
    motor:[['matic','Matic harian'],['maxi','Maxi scooter'],['retro','Retro & premium']],
    mobil:[['city-car','City car'],['hatchback','Hatchback'],['sedan','Sedan'],['mpv','MPV keluarga'],['suv','SUV'],['premium','Premium'],['van','Van & rombongan']]
  };
  let toastTimer;
  const notice = message => {const t=$('#toast');t.textContent=message;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),3500)};
  async function api(path,options={}) {
    const res=await fetch(path,{...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){const error = new Error(data.message || 'Layanan tidak dapat dihubungi.');error.status=res.status;throw error;}
    return data;
  }
  const routePath=location.pathname.replace(/\/$/,'')||'/';
  $('#menuToggle').addEventListener('click',()=>{const nav=$('#mainNav');const isOpen=nav.classList.toggle('open');$('#menuToggle').setAttribute('aria-expanded',String(isOpen))});
  for (const link of $$('#mainNav [data-nav]')) {
    if((routePath==='/'&&link.dataset.nav==='home') || routePath===`/${link.dataset.nav}` || (routePath==='/staff'&&link.dataset.nav==='login')) link.classList.add('active');
  }
  const pageIntro=(title,desc,kind='JELAJAH JOGJA')=>`<section class="page-intro"><div class="container"><div class="breadcrumb"><a href="/">Beranda</a> <span aria-hidden="true"> / </span> ${safe(title)}</div><span class="eyebrow">${safe(kind)}</span><h1>${safe(title)}</h1><p>${safe(desc)}</p></div></section>`;
  const spec = (name,value)=>`<div><small>${safe(name)}</small><strong>${safe(value)}</strong></div>`;
  const buttonLink=(text,href='/',style='btn')=>`<a class="${style}" href="${safe(href)}">${safe(text)} <span aria-hidden="true">↗</span></a>`;

  // Foto kendaraan nyata dari Wikimedia Commons (gratis dipakai sesuai lisensinya).
  // Tidak pernah mengganti model dengan foto kendaraan lain jika pencarian gagal.
  // JOGJATRANS_V3_PHOTO_WA — konfigurasi kontak layanan pelanggan.
  // Isi hanya nomor WA bisnis/publik dalam format 628xxxxxxxxxx, tanpa + atau 0 di depan.
  // Nomor ditampilkan di browser, jadi hindari menggunakan nomor pribadi jika tidak ingin dipublikasikan.
  const WHATSAPP_ADMIN_NUMBER='6281234567890';
  const whatsappDigits=WHATSAPP_ADMIN_NUMBER.replace(/\D/g,'');
  function whatsappUrl(res){
    if(!/^62[0-9]{8,13}$/.test(whatsappDigits))return '';
    const message=[
      'Halo Admin JogjaTrans, saya ingin konfirmasi reservasi.',
      'Kode booking: '+res.bookingId,
      'Kendaraan: '+res.vehicleName,
      'Periode: '+res.startDate+' s.d. '+res.endDate,
      'Layanan: '+(res.withDriver?'Dengan sopir':'Lepas kunci'),
      'Total tercatat: '+money(res.totalPrice),
      'Mohon bantu cek ketersediaan dan langkah selanjutnya. Terima kasih.'
    ].join('\n');
    // Kode akses privat dan nomor telepon pelanggan TIDAK dibagikan ke WhatsApp.
    return 'https://wa.me/'+whatsappDigits+'?text='+encodeURIComponent(message);
  }
  const imageCache=new Map();let photoWorkers=0;const photoQueue=[];
  // Nama file, pembuat, dan lisensi telah dicek pada halaman Commons aslinya.
  /* JOGJATRANS_V6_UI */
  const VERIFIED={
    HONDA_ADV_160:{file:'2026 Honda ADV160 Roadsync Type.jpg',author:'Chanokchon',license:'CC BY-SA 4.0'},
    HONDA_FORZA_250:{file:'Honda-forza-mf13-2018.jpg',author:'Forza13e',license:'CC BY-SA 4.0'},
    YAMAHA_XMAX_250:{file:'Yamaha XMAX 250 (front) parked near Masjid Nurul Ikhwaniyah - Jambi City, JA.jpg',author:'Firzafp',license:'CC BY 4.0'},
    YAMAHA_NMAX_TURBO:{file:'Yamaha NMAX Turbo 155 front side view in Indonesia.jpg',author:'Dedybudiman08',license:'CC BY-SA 4.0'},
    VESPA_GTS_300:{file:'Vespa GTS 300 - 3 May 2026.jpg',author:'Aethonatic',license:'CC0 1.0'},
    // Curated from the original Wikimedia Commons file pages, with creator and license attribution.
    HONDA_BEAT:{file:'2021 Honda BeAT Deluxe 110 (20220111).jpg',author:'オーバードライブ83',license:'CC BY-SA 4.0'},
    DAIHATSU_TERIOS:{file:'2023 Daihatsu Terios X ADS (front).jpg',author:'Alex Neman',license:'CC BY-SA 4.0'},
    MERCEDES_BENZ_E_CLASS:{file:'2024 Mercedes-Benz E-Class E350e Exclusive.jpg',author:'Chanokchon',license:'CC BY-SA 4.0'},
    HIACE:{file:'Toyota HiAce Premio in Melasti Beach, Bali (25-03-2026).jpg',author:'Sulthan Naufal',license:'CC BY-SA 4.0'},
    TOYOTA_HIACE_PREMIO:{file:'Toyota HiAce Premio in Melasti Beach, Bali (25-03-2026).jpg',author:'Sulthan Naufal',license:'CC BY-SA 4.0'},
    AVANZA:{file:'Toyota Avanza 1.5 G 2022.jpg',author:'Ethan Llamas',license:'CC BY-SA 4.0'},
    SCOOPY:{file:'2022 Honda Scoopy 110.jpg',author:'MoCars',license:'CC0 1.0'}
  };
  function getImage(item) {
    const id=String(item.id||'');
    if(imageCache.has(id)) return imageCache.get(id);
    const task=new Promise(resolve=>{photoQueue.push({item,resolve});runPhotoQueue()});imageCache.set(id,task);return task;
  }
  function runPhotoQueue(){
    while(photoWorkers<3&&photoQueue.length){const task=photoQueue.shift();photoWorkers++;
      imageFromCommons(task.item).then(task.resolve,()=>task.resolve(null)).finally(()=>{photoWorkers--;runPhotoQueue()});}
  }
  async function imageFromCommons(item){
    const name=item.name||'';
    const verified=VERIFIED[item.id];
    // Untuk file yang sudah diverifikasi, URL aslinya lebih stabil daripada pencarian umum.
    if(verified){
      const f=encodeURIComponent(verified.file.replaceAll(' ','_'));
      return {src:`https://commons.wikimedia.org/wiki/Special:FilePath/${f}?width=850`,
        source:`https://commons.wikimedia.org/wiki/File:${f}`,
        author:verified.author,license:verified.license};
    }
    const term=name;
    const params=new URLSearchParams({action:'query',generator:'search',gsrsearch:term,gsrnamespace:'6',gsrlimit:'15',prop:'imageinfo',iiprop:'url|size|extmetadata',iiurlwidth:'850',format:'json',formatversion:'2',origin:'*'});
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),9000);
    try {
      const resp=await fetch('https://commons.wikimedia.org/w/api.php?'+params,{signal:controller.signal});
      if(!resp.ok) return null;
      const json=await resp.json();
      const tokens=name.toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean);
      const candidates=(json.query?.pages||[]).filter(p=>p.imageinfo?.[0]);
      const normalize=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
      // Nama model harus cocok, tetapi kemiripan kata saja bukan verifikasi foto.
      // Cegah contoh fatal: mobil Honda Beat untuk motor Honda BeAT, E-Class klasik, Hiace tua, close-up emblem.
      const badParts=/\b(rear light|taillight|rear lamp|dashboard|interior|headlight|headlamp|badge|emblem|logo|engine|wheel|brochure|diecast|scale model|classic|vintage|historic|museum|toy)\b/i;
      const valid=candidates.filter(p=>{
        const title=normalize(p.title);
        const words=title.split(' ');
        if(!tokens.every(t=>words.includes(t)) && !title.replace(/[^a-z0-9]+/g,'').includes(tokens.join('')))return false;
        if(badParts.test(title))return false;
        const years=(p.title.match(/\b(?:19|20)\d{2}\b/g)||[]).map(Number);
        if(years.length&&Math.min(...years)<2022)return false;
        if(item.id==='HONDA_BEAT'&&!/\b(scooter|motorcycle|motorbike|be at|beat fi|beat 110)\b/i.test(title))return false;
        if(item.id==='MERCEDES_BENZ_E_CLASS'&&!/\b(202[2-9]|w213|w214)\b/i.test(title))return false;
        if(item.id==='HIACE'&&!/\b(202[2-9]|premio|commuter)\b/i.test(title))return false;
        const dimensions=p.imageinfo?.[0];
        const width=Number(dimensions?.width),height=Number(dimensions?.height);
        if(item.type==='mobil'&&width&&height&&width/height<1.15)return false;
        return true;
      });
      valid.sort((a,b)=>{
        const year=p=>Math.max(0,...(p.title.match(/\b20[0-9]{2}\b/g)||[]).map(Number));
        return year(b)-year(a);
      });
      const match=valid[0];
      if(!match) return null;
      const info=match.imageinfo[0],meta=info.extmetadata||{};
      const license=(meta.LicenseShortName?.value||'').replace(/<[^>]+>/g,'');
      if(!/(CC|public domain|PD-|GFDL)/i.test(license))return null;
      const author=(meta.Artist?.value||'Wikimedia Commons').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,100);
      return {src:info.thumburl||info.url,source:info.descriptionurl||`https://commons.wikimedia.org/wiki/${encodeURIComponent(match.title.replaceAll(' ','_'))}`,author,license};
    }catch{return null}finally{clearTimeout(timer)}
  }
  // Always display a neutral illustrative fallback, never a broken image or a wrong model photo.
  // An illustration is not presented as a verified photograph of the advertised model.
  function photoIllustration(model){
    const art=document.createElement('span');art.className='vehicle-photo-art';art.setAttribute('aria-hidden','true');
    if(model.type==='motor'){
      art.innerHTML='<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg"><g stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"><circle cx="84" cy="111" r="29"/><circle cx="277" cy="111" r="29"/><path d="M84 111L131 57h51l47 54h48M131 57l-12-21h40m70 75 10-60 33-9m-72-1 23-18 20 9m-92 47h-40M155 111l38-43h36"/><path d="M201 40l-13-17h-30"/></g></svg>';
    }else{
      art.innerHTML='<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg"><g stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M24 101h312V80c0-11-14-20-28-22l-39-6-34-33H126L88 57 40 66c-9 3-16 15-16 24z"/><path d="M106 57l26-28h99l27 28H106m71-28v28"/><circle cx="97" cy="104" r="25"/><circle cx="277" cy="104" r="25"/><path d="M25 87h34m247 0h29"/></g></svg>';
    }
    return art;
  }

  function addPhoto(el,model){
    const frame=document.createElement('div');frame.className='vehicle-media';
    const label=document.createElement('span');label.className='photo-label';label.textContent=CAT[model.category]||'JogjaTrans';
    const fallback=document.createElement('span');fallback.className='photo-fallback';fallback.textContent=model.name;fallback.title='Ilustrasi kendaraan; foto terverifikasi belum tersedia';
    const artwork=photoIllustration(model);
    frame.append(artwork,fallback,label);el.append(frame);
    getImage(model).then(photo=>{
      if(!photo||!frame.isConnected)return;
      const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.alt=`Foto ${model.name}, sumber Wikimedia Commons`;
      img.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center;background:#f4eee6;padding:9px;opacity:0;transition:opacity .25s ease';frame.prepend(img);img.onload=()=>{if(!frame.isConnected)return;fallback.remove();artwork.remove();img.style.opacity='1';const credit=document.createElement('span');credit.className='photo-credit';const link=document.createElement('a');link.href=photo.source;link.target='_blank';link.rel='noopener noreferrer';link.title=`${photo.author} — ${photo.license}`;link.textContent=`Foto: ${photo.author.slice(0,24)} · ${photo.license}`;credit.append(link);frame.append(credit)};
      img.onerror=()=>{img.remove()};img.src=photo.src;
    });
    return frame;
  }
  const datesQuery=(type='all',category='all',startDate=startInit,endDate=endInit,withDriver=false)=>new URLSearchParams({type,category,startDate,endDate,withDriver:String(withDriver)}).toString();
  async function vehiclesFor(type,category='all',startDate=startInit,endDate=endInit,withDriver=false){return (await api('/api/v1/rentals/vehicles?'+datesQuery(type,category,startDate,endDate,withDriver))).vehicles||[]}
  const itemHref=(v,s=startInit,e=endInit,driver=false)=>'/kendaraan?'+new URLSearchParams({id:v.id,startDate:s,endDate:e,withDriver:String(driver)});
  function vehicleCard(v,start=startInit,end=endInit,withDriver=false){
    const article=document.createElement('article');article.className='vehicle-card';addPhoto(article,v);
    const body=document.createElement('div');body.className='vehicle-info';
    body.innerHTML=`<span class="eyebrow">${safe(v.name.split(' ')[0])}</span><h3>${safe(v.name)}</h3><p class="vehicle-desc">${safe(v.description)}</p><div class="vehicle-tags"><span>${safe(CAT[v.category]||v.category)}</span><span>${safe(v.seats)} kursi</span><span>${safe(v.transmission)}</span></div><div class="vehicle-price"><strong>${money(v.dailyPrice)}</strong> <small>/ hari</small></div><div class="vehicle-stock${v.available?'':' no-stock'}">${v.available?`${safe(v.unitsAvailable)} unit pada periode ini`:'Belum tersedia pada tanggal tersebut'}</div><a class="btn btn-block" href="${safe(itemHref(v,start,end,withDriver))}">Lihat Detail <span aria-hidden="true">↗</span></a>`;
    article.append(body);return article;
  }

  async function home(){
    document.title='JogjaTrans — Jelajah Jogja, Sesukamu';
    main.innerHTML=`<section class="home-hero"><div class="container hero-grid"><div class="hero-copy"><span class="eyebrow light">DARI JOGJA, UNTUK SETIAP PERJALANAN</span><h1>Jelajah Jogja,<br><em>sesukamu.</em></h1><p>Sudut kota, jalanan heritage, hingga bentang alam istimewa. Temukan kendaraan yang tepat untuk setiap rencana perjalananmu.</p><div class="hero-actions">${buttonLink('Jelajahi Rental Mobil','/mobil','btn btn-ivory')}${buttonLink('Cari Rental Motor','/motor','btn btn-outline btn-ivory')}</div></div><div class="hero-visual"><div class="hero-arch"></div><div class="hero-photo" id="heroPhoto"><span class="photo-fallback">JogjaTrans</span></div><div class="hero-stamp"><small>YOGYAKARTA, INDONESIA</small><strong>Temukan ceritamu.</strong></div><span class="hero-kicker">A DIFFERENT WAY TO EXPLORE</span></div></div></section>
    <div class="container search-overlap"><div class="search-panel"><div class="search-panel-head"><strong>Cari kendaraan untuk perjalananmu</strong><small>Atur tanggal dan langsung jelajahi pilihan.</small></div><form class="search-bar" id="quickSearch"><label class="field">Kendaraan<select name="type"><option value="mobil">Rental Mobil</option><option value="motor">Rental Motor</option></select></label><label class="field">Kategori<select name="category" id="quickCategory"><option value="all">Semua kategori</option></select></label><label class="field">Mulai sewa<input name="startDate" type="date" required value="${safe(startInit)}" min="${dayOffset(0)}"></label><label class="field">Selesai sewa<input name="endDate" type="date" required value="${safe(endInit)}" min="${dayOffset(0)}"></label><button class="btn" type="submit">Cari Kendaraan ↗</button></form></div></div>
    <section class="section"><div class="container"><div class="section-heading"><div><span class="eyebrow">SESUAI RENCANA PERJALANAN</span><h2 class="section-title">Satu kota, banyak cara menjelajah.</h2></div><p>Pilih mulai dari motor praktis untuk berkeliling kota sampai mobil keluarga untuk berangkat bersama.</p></div><div class="category-grid"><a class="category-card" href="/motor?category=matic"><span class="category-icon">◇</span><span class="arrow">↗</span><div><h3>Motor Matic</h3><p>10 model · untuk keliling kota</p></div></a><a class="category-card" href="/motor?category=maxi"><span class="category-icon">◉</span><span class="arrow">↗</span><div><h3>Motor Maxi</h3><p>10 model · lebih leluasa</p></div></a><a class="category-card" href="/mobil?category=mpv"><span class="category-icon">▣</span><span class="arrow">↗</span><div><h3>Mobil Keluarga</h3><p>10 model · pergi bersama</p></div></a><a class="category-card" href="/mobil?category=premium"><span class="category-icon">✧</span><span class="arrow">↗</span><div><h3>Mobil Premium</h3><p>10 model · perjalanan istimewa</p></div></a></div></div></section>
    <section class="section paper-section"><div class="container"><div class="section-heading"><div><span class="eyebrow">PILIHAN ARMADA</span><h2 class="section-title">Temukan kendaraan favoritmu.</h2></div>${buttonLink('Lihat Semua Mobil','/mobil','btn btn-outline btn-sm')}</div><div class="vehicle-grid" id="featuredVehicles"><div class="empty-state"><p>Memuat armada pilihan…</p></div></div></div></section>
    <section class="section"><div class="container editorial"><div class="editorial-visual"><span class="watermark">JT</span><span class="caption-box">Dari Malioboro,<br>sampai ke mana pun.</span></div><div class="editorial-copy"><span class="eyebrow">DIBUAT UNTUK JOGJA</span><h2 class="section-title">Perjalanan yang terasa lebih personal.</h2><p>Jogja punya banyak cara untuk dikenang. Katalog kami membantu memilih kendaraan berdasarkan kebutuhan, periode sewa, dan gaya perjalanan, dengan proses reservasi yang mudah dipahami.</p><div class="feature-list"><div class="feature-line"><span class="feature-number">01</span><div><strong>Pilihan sesuai kebutuhan</strong><small>Motor harian, mobil keluarga, SUV, hingga rombongan.</small></div></div><div class="feature-line"><span class="feature-number">02</span><div><strong>Harga dan durasi jelas</strong><small>Perhitungan berdasarkan hari sewa dan opsi sopir untuk mobil.</small></div></div><div class="feature-line"><span class="feature-number">03</span><div><strong>Pemesanan mudah dicek</strong><small>Simpan kode reservasi dan akses privat untuk melihat status.</small></div></div></div>${buttonLink('Mulai Jelajah','/mobil')}</div></div></section>
    <section class="section paper-section"><div class="container"><div class="section-heading"><div><span class="eyebrow">TIGA LANGKAH MUDAH</span><h2 class="section-title">Dari rencana ke perjalanan.</h2></div></div><div class="steps-grid"><div class="step-card"><span class="step-num">01</span><h3>Pilih kendaraan</h3><p>Jelajahi kategori mobil atau motor dan tentukan kendaraan yang paling cocok.</p></div><div class="step-card"><span class="step-num">02</span><h3>Tentukan periode</h3><p>Isi tanggal sewa, periksa harga, dan pilih lepas kunci atau sopir untuk mobil.</p></div><div class="step-card"><span class="step-num">03</span><h3>Simpan reservasi</h3><p>Dapatkan kode booking dan kode akses untuk memeriksa data pemesanan.</p></div></div></div></section>
    <section class="section-tight"><div class="container"><div class="cta-banner"><div><span class="eyebrow light">PENAWARAN SETELAH RENTAL</span><h2>Sewa kendaraan dulu, opsi tambahan belakangan.</h2><p>Setelah reservasi rental tercatat, kamu bisa melihat rekomendasi Hotel JogjaStay dan Wisata Jogja langsung pada halaman konfirmasi.</p></div>${buttonLink('Pilih Rental Mobil','/mobil','btn btn-ivory')}</div></div></section>`;
    const quick=$('#quickSearch');
    function updateQuick(){const select=$('#quickCategory');select.replaceChildren(new Option('Semua kategori','all'),...CATEGORY[quick.elements.type.value].map(([v,label])=>new Option(label,v)))}
    quick.elements.type.addEventListener('change',updateQuick);updateQuick();
    quick.addEventListener('submit',event=>{event.preventDefault();const f=new FormData(quick),values=Object.fromEntries(f.entries());if(values.endDate<values.startDate){notice('Tanggal selesai tidak boleh lebih awal.');return}const type=values.type;delete values.type;location.href=`/${type}?${new URLSearchParams(values)}`});
    const hero=$('#heroPhoto');const anchor=document.createElement('div');getImage({id:'AVANZA',name:'Toyota Avanza'}).then(photo=>{if(!photo||!hero?.isConnected)return;const img=document.createElement('img');img.alt='Foto asli Toyota Avanza';img.onload=()=>{hero.replaceChildren(img);const link=document.createElement('a');link.href=photo.source;link.target='_blank';link.rel='noopener noreferrer';link.style.cssText='position:absolute;bottom:8px;right:10px;background:#281513ac;color:white;padding:3px 8px;font-size:9px;border-radius:5px';link.textContent=`Foto: ${photo.license}`;hero.append(link)};img.src=photo.src});
    try{const v=await vehiclesFor('mobil','mpv');const list=$('#featuredVehicles');if(list)list.replaceChildren(...v.slice(0,3).map(x=>vehicleCard(x)))}catch{const el=$('#featuredVehicles');if(el)el.innerHTML='<div class="empty-state">Katalog belum dapat dimuat. Silakan buka halaman Rental Mobil.</div>'}
  }

  async function catalog(kind){
    const isMotor=kind==='motor',label=isMotor?'Rental Motor':'Rental Mobil';document.title=`${label} | JogjaTrans Yogyakarta`;
    main.innerHTML=pageIntro(label,isMotor?'Matic harian, maxi scooter, dan pilihan retro untuk berkeliling Jogja. Tanpa motor sport.':'Mulai city car sampai premium dan van. Pilih sesuai kebutuhan, bukan sekadar ukuran kendaraan.',`${isMotor?'30 PILIHAN MODEL MOTOR':'70 PILIHAN MODEL MOBIL'}`)+`<section class="page-body"><div class="container catalog-layout"><aside class="filter-panel"><div class="filter-heading"><h2>Filter Armada</h2><button id="resetFilters" type="button" class="text-link" style="background:none;border:0">Reset</button></div><form id="filterForm"><label class="field">Kategori<select name="category"><option value="all">Semua kategori</option>${CATEGORY[kind].map(([v,label])=>`<option value="${v}">${safe(label)}</option>`).join('')}</select></label><label class="field">Merek<select name="brand"><option value="all">Semua merek</option></select></label><label class="field">Tanggal mulai<input type="date" name="startDate" required min="${dayOffset(0)}" value="${safe(startInit)}"></label><label class="field">Tanggal selesai<input type="date" name="endDate" required min="${dayOffset(0)}" value="${safe(endInit)}"></label>${isMotor?'':`<label class="field">Layanan<select name="withDriver"><option value="false">Lepas kunci</option><option value="true">Dengan sopir</option></select></label>`}<label class="field">Harga per hari<select name="budget"><option value="all">Semua harga</option><option value="400000">Di bawah Rp400.000</option><option value="750000">Di bawah Rp750.000</option><option value="1500000">Di bawah Rp1.500.000</option></select></label></form><div class="filter-note">Ketersediaan mengikuti rentang tanggal. Foto diambil dari sumber Wikimedia Commons apabila tersedia untuk model yang sesuai.</div></aside><div><div class="catalog-top"><div><strong id="resultsCount">Menyiapkan armada…</strong><small id="resultsNote" style="display:block">Harga dihitung per hari.</small></div><label class="field">Urutkan<select id="sortMode"><option value="popular">Rekomendasi</option><option value="price-low">Harga terendah</option><option value="price-high">Harga tertinggi</option><option value="name">Nama A–Z</option></select></label></div><div class="vehicle-grid" id="catalogGrid"><div class="empty-state">Memuat katalog kendaraan…</div></div><div class="pagination" id="pagination"></div></div></div></section>`;
    const form=$('#filterForm');form.elements.category.value=CATEGORY[kind].some(([v])=>v===query.get('category'))?query.get('category'):'all';
    if(!isMotor)form.elements.withDriver.value=query.get('withDriver')==='true'?'true':'false';
    let baseVehicles=[],filtered=[],page=1,sequence=0;
    function render(){
      const budget=form.elements.budget.value,brand=form.elements.brand.value,mode=$('#sortMode').value;
      filtered=baseVehicles.filter(v=>(brand==='all'||v.name.split(' ')[0]===brand)&&(budget==='all'||v.dailyPrice<=Number(budget)));
      if(mode==='price-low')filtered.sort((a,b)=>a.dailyPrice-b.dailyPrice);
      if(mode==='price-high')filtered.sort((a,b)=>b.dailyPrice-a.dailyPrice);
      if(mode==='name')filtered.sort((a,b)=>a.name.localeCompare(b.name,'id'));
      const total=Math.max(1,Math.ceil(filtered.length/12));page=Math.min(page,total);
      const grid=$('#catalogGrid');grid.replaceChildren();
      const selected=filtered.slice((page-1)*12,page*12);
      if(!selected.length)grid.innerHTML='<div class="empty-state"><h3>Belum ada pilihan yang sesuai</h3><p>Coba ubah kategori, harga, atau periode sewa.</p></div>';
      else grid.append(...selected.map(v=>vehicleCard(v,form.elements.startDate.value,form.elements.endDate.value,!isMotor&&form.elements.withDriver.value==='true')));
      $('#resultsCount').textContent=`${filtered.length} model ditemukan`;
      $('#resultsNote').textContent=`${form.elements.startDate.value} – ${form.elements.endDate.value} · ${filtered.filter(v=>v.available).length} model tersedia`;
      const pagination=$('#pagination');pagination.replaceChildren();
      if(total>1){
        const prev=document.createElement('button');prev.className='btn btn-outline btn-sm';prev.textContent='← Sebelumnya';prev.disabled=page===1;prev.onclick=()=>{page--;render();scrollToGrid()};
        const next=document.createElement('button');next.className='btn btn-outline btn-sm';next.textContent='Berikutnya →';next.disabled=page===total;next.onclick=()=>{page++;render();scrollToGrid()};
        const text=document.createElement('span');text.textContent=`${page} / ${total}`;pagination.append(prev,text,next);
      }
    }
    const scrollToGrid=()=>$('#catalogGrid').scrollIntoView({behavior:'smooth',block:'start'});
    async function refresh(){
      const seq=++sequence;const value=Object.fromEntries(new FormData(form).entries());
      if(value.endDate<value.startDate){$('#catalogGrid').innerHTML='<div class="empty-state">Tanggal selesai harus sesudah atau sama dengan tanggal mulai.</div>';return}
      $('#resultsCount').textContent='Mencari kendaraan…';
      try{
        baseVehicles=await vehiclesFor(kind,value.category,value.startDate,value.endDate,!isMotor&&value.withDriver==='true');
        if(seq!==sequence)return;
        const brands=[...new Set(baseVehicles.map(v=>v.name.split(' ')[0]))].sort();
        const select=form.elements.brand,old=select.value;select.replaceChildren(new Option('Semua merek','all'),...brands.map(n=>new Option(n,n)));select.value=brands.includes(old)?old:'all';page=1;render();
      }catch(err){if(seq===sequence){$('#resultsCount').textContent='Katalog gagal dimuat';$('#catalogGrid').innerHTML=`<div class="empty-state"><h3>Belum dapat terhubung</h3><p>${safe(err.message)}</p><button class="btn btn-sm" id="retryLoad">Coba lagi</button></div>`;$('#retryLoad').onclick=refresh;}}
    }
    for(const name of ['category','startDate','endDate','withDriver'])if(form.elements[name])form.elements[name].addEventListener('change',refresh);
    for(const name of ['brand','budget'])form.elements[name].addEventListener('change',()=>{page=1;render()});
    $('#sortMode').addEventListener('change',()=>{page=1;render()});
    $('#resetFilters').addEventListener('click',()=>{form.reset();form.elements.startDate.value=dayOffset(1);form.elements.endDate.value=dayOffset(2);refresh()});
    refresh();
  }

  async function details(){
    const id=query.get('id');if(!id){location.replace('/mobil');return}
    main.innerHTML=pageIntro('Detail Kendaraan','Lihat detail model, pilihan layanan, dan lanjutkan reservasi.')+'<section class="page-body"><div class="container" id="detailRoot">Memuat detail kendaraan…</div></section>';
    try{
      const v=await api('/api/v1/rentals/vehicles/'+encodeURIComponent(id));document.title=`${v.name} | JogjaTrans`;
      const target=$('#detailRoot');target.innerHTML=`<div class="details-layout"><div id="detailPhoto" class="detail-visual"></div><div class="detail-content"><span class="eyebrow">${safe(CAT[v.category]||v.category)} · ${safe(v.name.split(' ')[0])}</span><h1>${safe(v.name)}</h1><p>${safe(v.description)}</p><div class="detail-specs">${spec('Kategori',CAT[v.category]||v.category)}${spec('Kapasitas',v.seats+' kursi')}${spec('Transmisi',v.transmission)}${spec('Layanan',v.type==='motor'?'Lepas kunci':'Lepas kunci / sopir')}</div><span class="eyebrow">MULAI DARI</span><div class="detail-price">${money(v.dailyPrice)} <small>/ hari</small></div><p class="form-hint">Harga total dan stok dihitung setelah memilih periode sewa.</p><form id="detailForm" class="form-grid" style="margin-top:22px"><label class="field">Mulai sewa<input type="date" name="startDate" required value="${safe(startInit)}" min="${dayOffset(0)}"></label><label class="field">Selesai sewa<input type="date" name="endDate" required value="${safe(endInit)}" min="${dayOffset(0)}"></label>${v.type==='mobil'?`<label class="field span-2">Layanan<select name="withDriver"><option value="false">Lepas kunci</option><option value="true">Dengan sopir (+${money(v.driverDailyPrice)}/hari)</option></select></label>`:''}<div class="span-2"><button class="btn btn-block" type="submit">Lanjut Reservasi ↗</button></div></form></div></div>`;
      if(v.type==='mobil')$('#detailForm').elements.withDriver.value=query.get('withDriver')==='true'?'true':'false';
      addPhoto($('#detailPhoto'),v);
      $('#detailForm').addEventListener('submit',event=>{event.preventDefault();const f=new FormData(event.currentTarget),data=Object.fromEntries(f.entries());if(data.endDate<data.startDate){notice('Tanggal sewa tidak valid.');return}location.href='/reservasi?'+new URLSearchParams({vehicle:v.id,startDate:data.startDate,endDate:data.endDate,withDriver:data.withDriver||'false'})});
    }catch(err){$('#detailRoot').innerHTML=`<div class="empty-state"><h3>Kendaraan tidak ditemukan</h3><p>${safe(err.message)}</p>${buttonLink('Kembali ke katalog','/mobil')}</div>`}
  }

  // Add-on is a contextual offer after a successful rental, NOT a package builder.
  // This function only calls public read-only partner APIs; booking stays with each provider.
  function loadPostRentalOffers(root){
    const panel=root.querySelector('#rentalPartnerOffers');if(!panel)return;
    const select=panel.querySelector('#partnerOfferRegion');
    const hotelList=panel.querySelector('#partnerOfferHotelList');
    const wisataList=panel.querySelector('#partnerOfferWisataList');
    const note=panel.querySelector('#partnerOfferFeedback');
    const reload=panel.querySelector('#partnerOfferReload');
    let requestId=0;
    function setMessage(target,message){target.textContent=message;}
    function renderOfferList(target,items,kind){
      if(!items.length){setMessage(target,'Belum ada penawaran yang tersedia untuk wilayah ini.');return;}
      const list=document.createElement('ul');list.className='rental-offer-list';
      for(const entry of items.slice(0,4)){
        const li=document.createElement('li');
        const title=document.createElement('strong');title.textContent=String(entry.name||'');
        const subtitle=document.createElement('small');
        subtitle.textContent=kind==='hotel'?String(entry.area||entry.city||''):'Tempat wisata di '+String(entry.city||select.value);
        li.append(title,subtitle);list.append(li);
      }
      target.replaceChildren(list);
    }
    async function refresh(){
      const region=select.value;const mine=++requestId;
      if(!region){
        setMessage(hotelList,'Pilih wilayah tujuan untuk melihat penginapan.');
        setMessage(wisataList,'Pilih wilayah tujuan untuk melihat tempat wisata.');
        note.textContent='Wilayah dipilih oleh pelanggan; tidak disimpulkan dari kendaraan.';return;
      }
      note.textContent='Mengambil penawaran langsung dari layanan mitra…';
      setMessage(hotelList,'Memuat hotel…');setMessage(wisataList,'Memuat wisata…');reload.disabled=true;
      const urls=[
        '/api/v1/integrations/hotels?city='+encodeURIComponent(region),
        '/api/v1/integrations/wisata?region='+encodeURIComponent(region)
      ];
      const results=await Promise.allSettled(urls.map(url=>api(url,{cache:'no-store'})));
      if(mine!==requestId||!panel.isConnected)return;
      const [hotels,wisata]=results;
      if(hotels.status==='fulfilled'&&hotels.value?.city===region&&Array.isArray(hotels.value.hotels)){
        renderOfferList(hotelList,hotels.value.hotels.filter(x=>x&&x.city===region&&x.name),'hotel');
      }else setMessage(hotelList,'Penawaran hotel belum dapat dimuat. Coba lagi nanti.');
      if(wisata.status==='fulfilled'&&Array.isArray(wisata.value.destinations)){
        renderOfferList(wisataList,wisata.value.destinations.filter(x=>x&&x.city===region&&x.name),'wisata');
      }else setMessage(wisataList,'Penawaran wisata belum dapat dimuat. Coba lagi nanti.');
      note.textContent='Penawaran diambil dari API penyedia; ketersediaan dan harga akhir diperiksa di aplikasi mitra.';
      reload.disabled=false;
    }
    select.addEventListener('change',()=>{void refresh()});
    reload.addEventListener('click',()=>{void refresh()});
    void refresh();
  }
  async function booking(){
    const id=query.get('vehicle');document.title='Reservasi Kendaraan | JogjaTrans';
    main.innerHTML=pageIntro('Reservasi Kendaraan','Atur periode dan periksa ringkasan sebelum mengonfirmasi reservasi.','LANGKAH SELANJUTNYA')+`<section class="page-body"><div class="container" id="bookingRoot">${!id?`<div class="empty-state"><h3>Pilih kendaraan terlebih dahulu.</h3><p>Temukan kendaraan yang sesuai sebelum membuat reservasi.</p>${buttonLink('Pilih Mobil','/mobil')} ${buttonLink('Pilih Motor','/motor','btn btn-outline')}</div>`:'Memuat detail reservasi…'}</div></section>`;
    if(!id)return;
    try{
      const vehicle=await api('/api/v1/rentals/vehicles/'+encodeURIComponent(id));
      const root=$('#bookingRoot');root.innerHTML=`<div class="booking-layout"><div class="panel"><span class="eyebrow">KONFIRMASI PEMESANAN</span><h2>Lengkapi data reservasi</h2><form id="bookingForm" class="form-grid"><label class="field">Mulai sewa<input name="startDate" type="date" required min="${dayOffset(0)}" value="${safe(startInit)}"></label><label class="field">Selesai sewa<input name="endDate" type="date" required min="${dayOffset(0)}" value="${safe(endInit)}"></label>${vehicle.type==='mobil'?`<label class="field span-2">Pilihan layanan<select name="withDriver"><option value="false">Lepas kunci</option><option value="true">Dengan sopir</option></select></label>`:''}<label class="field">Nama pemesan<input name="customerName" required minlength="2" maxlength="100" autocomplete="name" placeholder="Nama lengkap"></label><label class="field">Nomor kontak<input name="customerPhone" type="tel" required minlength="9" maxlength="20" autocomplete="tel" placeholder="08xxxxxxxxxx"></label><div class="span-2"><div class="notice">Reservasi dicatat dalam sistem. Tidak ada pembayaran online atau konfirmasi operator otomatis pada tahap ini. Simpan kode reservasi dan kode akses secara pribadi.</div><button type="submit" class="btn btn-block" id="submitBooking">Konfirmasi Reservasi ↗</button><p class="form-status" id="bookingMessage" role="status"></p></div></form></div><aside class="panel summary-panel"><span class="eyebrow">RINGKASAN RESERVASI</span><h2>${safe(vehicle.name)}</h2><div id="bookingSummary">Menghitung harga…</div></aside></div>`;
      const form=$('#bookingForm');if(vehicle.type==='mobil')form.elements.withDriver.value=query.get('withDriver')==='true'?'true':'false';
      let current=null,requestId=0;
      async function price(){const seq=++requestId,from=form.elements.startDate.value,to=form.elements.endDate.value,driver=vehicle.type==='mobil'&&form.elements.withDriver.value==='true';
        if(!validDate(from)||!validDate(to)||to<from){$('#bookingSummary').textContent='Periksa rentang tanggal.';current=null;return}
        try{
          const list=await vehiclesFor(vehicle.type,'all',from,to,driver);if(seq!==requestId)return;
          current=list.find(x=>x.id===vehicle.id)||null;
          $('#bookingSummary').innerHTML=current?`<div class="summary-row"><span>Model</span><strong>${safe(vehicle.name)}</strong></div><div class="summary-row"><span>Mulai</span><strong>${safe(from)}</strong></div><div class="summary-row"><span>Selesai</span><strong>${safe(to)}</strong></div><div class="summary-row"><span>Durasi</span><strong>${safe(current.days)} hari</strong></div><div class="summary-row"><span>Layanan</span><strong>${driver?'Dengan sopir':'Lepas kunci'}</strong></div><div class="summary-row"><span>Tarif per hari</span><strong>${money(current.dailyPrice+(driver?current.driverDailyPrice:0))}</strong></div><div class="summary-total"><span>Total</span><strong>${money(current.totalPrice)}</strong></div><p class="form-hint">${current.available?`${current.unitsAvailable} unit tersedia pada tanggal ini`:'Unit tidak tersedia pada tanggal ini'}</p>`:'Pilihan belum tersedia.';
          $('#submitBooking').disabled=!current?.available;
        }catch(e){if(seq===requestId){current=null;$('#submitBooking').disabled=true;$('#bookingSummary').textContent=e.message}}
      }
      for(const fld of ['startDate','endDate','withDriver'])if(form.elements[fld])form.elements[fld].addEventListener('change',price);
      let bookingKey=crypto.randomUUID();
      form.addEventListener('submit',async event=>{
        event.preventDefault();if(!current?.available){notice('Periksa kembali stok kendaraan.');return}
        const values=Object.fromEntries(new FormData(form).entries());const btn=$('#submitBooking');btn.disabled=true;$('#bookingMessage').textContent='Mencatat reservasi…';
        try{
          const result=await api('/api/v1/rentals/bookings',{method:'POST',headers:{'Idempotency-Key':bookingKey},body:JSON.stringify({vehicleId:vehicle.id,startDate:values.startDate,endDate:values.endDate,withDriver:values.withDriver==='true',customerName:values.customerName.trim(),customerPhone:values.customerPhone.trim()})});
          const wa=whatsappUrl(result);
          const waPanel=wa?`<div class="wa-confirm"><a class="btn wa-btn" id="confirmWA" href="${safe(wa)}" target="_blank" rel="noopener noreferrer">Konfirmasi ke Admin via WhatsApp ↗</a><small>WhatsApp dibuka dengan pesan siap kirim. Tekan Kirim untuk menghubungi admin; reservasi tetap tercatat di JogjaTrans.</small></div>`:'';
          root.innerHTML=`<div class="success-pane"><span class="success-mark">✓</span><span class="eyebrow">RESERVASI TERCATAT</span><h1>Terima kasih, reservasi diterima.</h1><p>Simpan kedua kode ini untuk memeriksa reservasi kapan saja.</p><div class="codes"><div class="code-card"><small>Kode booking</small><code id="resultBookingId">${safe(result.bookingId)}</code><button type="button" data-copy="resultBookingId">Salin kode</button></div><div class="code-card"><small>Kode akses privat</small><code id="resultToken">${safe(result.accessToken)}</code><button type="button" data-copy="resultToken">Salin kode</button></div></div><p><strong>${safe(result.vehicleName)}</strong> · ${safe(result.days)} hari · ${money(result.totalPrice)}</p><div class="notice">Kode akses hanya diberikan pada saat pemesanan berhasil. Jangan bagikan kepada orang lain.</div>${waPanel}<section class="rental-partner-offers" id="rentalPartnerOffers" aria-label="Penawaran setelah rental"><div class="rental-partner-head"><span class="eyebrow">PENAWARAN TAMBAHAN</span><h2>Mau sekalian cari hotel atau tempat wisata?</h2><p>Reservasi kendaraanmu sudah tercatat. Berikut penawaran opsional dari mitra JogjaTrans; tidak perlu memilihnya untuk melanjutkan.</p></div><label class="field rental-partner-region">Wilayah tujuan<select id="partnerOfferRegion"><option value="">Pilih wilayah untuk melihat penawaran</option><option>Kota Yogyakarta</option><option>Sleman</option><option>Bantul</option><option>Gunungkidul</option><option>Kulon Progo</option></select></label><div class="rental-partner-grid"><article><span class="eyebrow">JOGJASTAY</span><h3>Butuh penginapan?</h3><div id="partnerOfferHotelList" aria-live="polite">Pilih wilayah tujuan terlebih dahulu.</div><a href="https://jogjastay-hotel-service.jogjawisata.workers.dev" target="_blank" rel="noopener noreferrer">Cari kamar di JogjaStay ↗</a></article><article><span class="eyebrow">WISATA JOGJA</span><h3>Punya tempat yang ingin dikunjungi?</h3><div id="partnerOfferWisataList" aria-live="polite">Pilih wilayah tujuan terlebih dahulu.</div><a href="https://wisata-jogja-ten.vercel.app" target="_blank" rel="noopener noreferrer">Lihat wisata di Wisata Jogja ↗</a></article></div><button type="button" class="btn btn-outline btn-sm" id="partnerOfferReload">Muat ulang penawaran</button><p class="rental-offer-note" id="partnerOfferFeedback" role="status">Pilihan ini tidak menambah biaya maupun membuat reservasi Hotel/Wisata.</p></section>${buttonLink('Cek Reservasi','/cek-booking')} ${buttonLink('Kembali ke beranda','/','btn btn-outline')}</div>`;
          $('[data-copy]',root).forEach(b=>b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#'+b.dataset.copy).textContent);notice('Kode tersalin')}catch{notice('Pilih dan salin kode secara manual')}}));
          loadPostRentalOffers(root);
        }catch(e){btn.disabled=false;$('#bookingMessage').textContent=e.message}
      });
      price();
    }catch(e){$('#bookingRoot').innerHTML=`<div class="empty-state"><h3>Belum bisa membuka reservasi</h3><p>${safe(e.message)}</p>${buttonLink('Pilih Kendaraan','/mobil')}</div>`}
  }

  function lookup(){
    document.title='Cek Booking | JogjaTrans';
    main.innerHTML=pageIntro('Cek Reservasi','Temukan kembali detail reservasi rental ataupun perjalanan dengan kode booking dan kode akses privat.')+`<section class="page-body"><div class="container"><div class="panel lookup-panel"><span class="eyebrow">STATUS RESERVASI</span><h2>Masukkan kode reservasi</h2><form id="lookupForm" class="form-grid"><label class="field span-2">Kode booking<input name="bookingId" required placeholder="RT-XXXXXXXXXX atau TR-XXXXXXXXXX" autocomplete="off"></label><label class="field span-2">Kode akses privat<input name="accessToken" type="password" required placeholder="Kode yang diterima setelah pemesanan" autocomplete="off"></label><div class="span-2"><button class="btn btn-block" type="submit">Periksa Booking ↗</button><p id="lookupMessage" class="form-status" role="status"></p></div></form><div class="lookup-result" id="lookupResult"></div></div></div></section>`;
    $('#lookupForm').addEventListener('submit',async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget).entries());const code=data.bookingId.toUpperCase().trim(),token=data.accessToken.trim();if(!/^((RT)|(TR))-[A-Z0-9]{10}$/.test(code)||token.length<10){$('#lookupMessage').textContent='Periksa format kode booking dan kode akses.';return}
      $('#lookupMessage').textContent='Memeriksa reservasi…';$('#lookupResult').replaceChildren();
      try{const uri=code.startsWith('RT-')?'/api/v1/rentals/bookings/':'/api/v1/transport/bookings/';const result=await api(uri+encodeURIComponent(code),{headers:{'X-Booking-Token':token}});$('#lookupMessage').textContent='Reservasi ditemukan.';const rows=[['Kode',result.bookingId],['Kendaraan',result.vehicleName||result.optionId],['Periode',result.startDate?result.startDate+' – '+result.endDate:result.travelDate],['Total',money(result.totalPrice)],['Status',STATUS_LABEL[result.status]||result.status]];$('#lookupResult').innerHTML=`<span class="status-tag">${safe(STATUS_LABEL[result.status]||result.status)}</span>${rows.map(([label,value])=>`<div class="summary-row"><span>${safe(label)}</span><strong>${safe(value)}</strong></div>`).join('')}`;
      }catch(e){$('#lookupMessage').textContent=e.status===404?'Booking tidak ditemukan atau kode akses tidak cocok.':e.message}
    });
  }

  // INTEROP_V8: existing three-API contract retained for compatibility.
  // INTEROP_V9: Transport-first partner recommendations; the bundling aggregator lives in Itinerary Yogyakarta.
  // Partner APIs determine what we display; this page does not create partner bookings.
  async function services(){
    document.title='Layanan Terhubung | JogjaTrans';
    const regions=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
    main.innerHTML=`
      <section class="interop-hero"><div class="container interop-hero-inner">
        <div class="interop-hero-copy"><span class="eyebrow">JOGJATRANS / EKOSISTEM PERJALANAN</span>
          <h1>Pilih kendaraan.<br><em>Lengkapi perjalananmu.</em></h1>
          <p>Mulai dari rental JogjaTrans, kemudian temukan penginapan JogjaStay serta destinasi Wisata Jogja yang relevan. Data ditarik dari aplikasi masing-masing, bukan disalin menjadi katalog baru.</p>
        </div>
        <div class="interop-flow" aria-label="Tiga layanan terintegrasi">
          <div><span>01</span><strong>Kendaraan</strong><small>JogjaTrans</small></div>
          <i aria-hidden="true">→</i>
          <div><span>02</span><strong>Penginapan</strong><small>JogjaStay</small></div>
          <i aria-hidden="true">→</i>
          <div><span>03</span><strong>Destinasi</strong><small>Wisata Jogja</small></div>
        </div>
      </div></section>
      <section class="page-body interop-body"><div class="container">
        <form id="interopForm" class="interop-toolbar">
          <div class="interop-toolbar-heading"><span class="eyebrow">LAYANAN UTAMA: TRANSPORT</span><strong>Cari kendaraan & rekomendasi</strong><p>Wilayah dipakai untuk menemukan hotel serta destinasi dari layanan mitra.</p></div>
          <label class="field">Wilayah<select name="region" id="interopRegion">${regions.map(x=>`<option value="${safe(x)}"${x==='Sleman'?' selected':''}>${safe(x)}</option>`).join('')}</select></label>
          <label class="field">Mulai sewa<input type="date" id="interopFrom" name="startDate" required min="${safe(dayOffset(0))}" value="${safe(startInit)}"></label>
          <label class="field">Selesai sewa<input type="date" id="interopTo" name="endDate" required min="${safe(dayOffset(0))}" value="${safe(endInit)}"></label>
          <label class="field">Kendaraan<select id="interopType" name="type"><option value="mobil">Mobil</option><option value="motor">Motor</option></select></label>
          <button type="submit" class="btn interop-submit">Perbarui pilihan <span aria-hidden="true">↗</span></button>
          <p id="interopFormMessage" class="interop-form-message" role="status"></p>
        </form>
        ${query.get('vehicleId')?'<p class="interop-followup-note"><strong>Lanjutkan setelah memilih rental:</strong> lihat hotel dan wisata yang sesuai wilayah tujuan. Layanan tambahan tidak otomatis dipesan.</p>':''}
        <div class="interop-sources" aria-label="Kondisi sumber data">
          <span>DATA DARI API</span>
          <div id="interopSourceHotel"><b>JogjaStay</b><small>Menyiapkan…</small></div>
          <div id="interopSourceWisata"><b>Wisata Jogja</b><small>Menyiapkan…</small></div>
          <div id="interopSourceTransport"><b>JogjaTrans</b><small>Menyiapkan…</small></div>
        </div>
        <div class="interop-workspace">
          <section class="interop-explore" aria-label="Pilihan perjalanan">
            <div class="interop-step-heading"><div><span class="eyebrow">JELAJAHI LAYANAN</span><h2 id="interopHeading">Pilih kendaraan</h2><p id="interopSubheading">Pilih rental, lalu temukan hotel serta wisata yang cocok dengan wilayah tujuan.</p></div><span id="interopResultCount" class="interop-count">—</span></div>
            <div class="interop-tabs" role="tablist" aria-label="Jenis layanan">
              <button type="button" role="tab" aria-selected="true" id="interopTabTransport" aria-controls="interopResults" class="is-active" data-interop-tab="transport"><span>01</span> Rental</button>
              <button type="button" role="tab" aria-selected="false" id="interopTabHotel" aria-controls="interopResults" data-interop-tab="hotel"><span>02</span> Hotel</button>
              <button type="button" role="tab" aria-selected="false" id="interopTabWisata" aria-controls="interopResults" data-interop-tab="wisata"><span>03</span> Wisata</button>
            </div>
            <div class="interop-search"><label for="interopSearch">Cari dalam daftar</label><input id="interopSearch" type="search" placeholder="Cari nama atau wilayah..." autocomplete="off"></div>
            <div id="interopResults" class="interop-results" role="tabpanel" aria-labelledby="interopTabTransport" aria-live="polite">Mengambil data layanan…</div>
            <div id="interopMoreWrap" class="interop-more-wrap" hidden><button type="button" class="btn btn-outline" id="interopMore">Tampilkan pilihan lainnya</button></div>
          </section>
          <aside class="interop-plan" aria-label="Ringkasan pilihan">
            <div class="interop-plan-top"><span class="eyebrow">REKOMENDASI LINTAS LAYANAN</span><h2>Lengkapi rentalmu.</h2><p>Pilihan kendaraan dapat dilengkapi referensi hotel dan wisata. Reservasi masing-masing tetap dilakukan pada penyedia layanan. Bundling paket utuh ditangani aplikasi Itinerary Yogyakarta.</p></div>
            <div class="interop-plan-region"><span>WILAYAH</span><strong id="interopPlanRegion">Sleman</strong><small id="interopPlanDates"></small></div>
            <div id="interopPlanItems" class="interop-plan-items"></div>
            <div class="interop-plan-actions"><button class="btn btn-block" type="button" id="interopCopy" disabled>Salin pilihan layanan <span aria-hidden="true">↗</span></button><button type="button" class="interop-clear" id="interopClear">Hapus pilihan</button><p id="interopCopyInfo" role="status"></p><textarea id="interopCopyFallback" readonly hidden aria-label="Teks rencana untuk disalin"></textarea></div>
            <div class="interop-partner-links"><span>LANJUTKAN PADA PEMILIK LAYANAN</span><a href="https://jogjastay-hotel-service.jogjawisata.workers.dev" target="_blank" rel="noopener noreferrer">JogjaStay <span aria-hidden="true">↗</span></a><a href="https://wisata-jogja-ten.vercel.app" target="_blank" rel="noopener noreferrer">Wisata Jogja <span aria-hidden="true">↗</span></a><a href="/mobil" id="interopRentalLink">Katalog rental JogjaTrans <span aria-hidden="true">↗</span></a></div>
          </aside>
        </div>
        <div class="interop-disclaimer"><strong>Interoperabilitas yang digunakan</strong><p>JogjaTrans menggunakan katalog Hotel JogjaStay dan Wisata Jogja melalui API. Hubungan rekomendasi berdasarkan <strong>kabupaten/kota</strong>, bukan jarak atau waktu tempuh. Harga dan ketersediaan kamar atau tiket diperiksa pada layanan penyedia. Stok serta tarif rental dibaca menurut tanggal dari JogjaTrans. Pemilihan layanan di sini <strong>tidak membuat reservasi</strong>. Untuk menggabungkan dan menyimpan paket lintas layanan secara utuh, gunakan aplikasi Itinerary Yogyakarta.</p></div>
      </div></section>`;

    // Context from rental confirmation uses public product ID and dates only, never tokens or personal data.
    const relatedVehicleId=/^[A-Z0-9_]{2,64}$/.test(query.get('vehicleId')||'')?query.get('vehicleId'):'';
    const relatedType=['mobil','motor'].includes(query.get('type'))?query.get('type'):'mobil';
    if(relatedVehicleId)$('#interopType').value=relatedType;
    const state={
      region:'Sleman',from:startInit,to:endInit,type:relatedType,tab:relatedVehicleId?'hotel':'transport',
      hotels:[],wisata:[],transport:[],selectedHotel:null,selectedWisata:[],selectedTransport:null,
      status:{hotel:'loading',wisata:'loading',transport:'loading'},errors:{},showAll:false
    };
    let sequence=0;
    const sourceIds={hotel:'interopSourceHotel',wisata:'interopSourceWisata',transport:'interopSourceTransport'};
    const labels={hotel:'Hotel JogjaStay',wisata:'Destinasi Wisata Jogja',transport:'Kendaraan JogjaTrans'};
    const nouns={hotel:'hotel',wisata:'destinasi',transport:'kendaraan'};
    const getRows=type=>type==='hotel'?state.hotels:type==='wisata'?state.wisata:state.transport;
    const itemId=(type,item)=>String(type==='hotel'?item.hotelId:type==='wisata'?item.destinationId:item.id);
    const chosen=(type,id)=>type==='hotel'?String(state.selectedHotel)===String(id):type==='wisata'?state.selectedWisata.includes(String(id)):String(state.selectedTransport)===String(id);
    const statusText=type=>state.status[type]==='loading'?'Memuat…':state.status[type]==='error'?'Tidak terhubung':state.status[type]==='empty'?`${labels[type]} · data kosong`:`${getRows(type).length} ${nouns[type]}`;
    const statusClass=type=>`interop-source-${state.status[type]}`;
    function renderSources(){
      for(const type of ['hotel','wisata','transport']){
        const el=$('#'+sourceIds[type]);el.className=statusClass(type);
        const small=el.querySelector('small');small.textContent=statusText(type);
      }
    }
    const feeLabel=raw=>{
      if(raw===null||raw===undefined||String(raw).trim()==='')return '';
      const n=Number(raw);return Number.isFinite(n)&&n>=0?money(n):'';
    };
    const stringVal=(val,fallback='')=>String(val===null||val===undefined?fallback:val);
    function renderResults(){
      const type=state.tab,term=$('#interopSearch').value.trim().toLocaleLowerCase('id-ID');
      const list=getRows(type).filter(x=>(stringVal(x.name)+' '+stringVal(x.area)+' '+stringVal(x.city)+' '+stringVal(x.category)).toLocaleLowerCase('id-ID').includes(term));
      const shown=state.showAll?list:list.slice(0,12);
      $('#interopHeading').textContent=type==='hotel'?'Temukan tempat menginap':type==='wisata'?'Tempat yang ingin kamu kunjungi':'Pilih kendaraan perjalanan';
      $('#interopSubheading').textContent=type==='hotel'?'Penginapan dari JogjaStay, sesuai wilayah yang dipilih.':type==='wisata'?'Pilih hingga tiga tempat wisata untuk satu rencana.':'Stok dan tarif dari JogjaTrans sesuai periode sewa.';
      $('#interopResultCount').textContent=state.status[type]==='ready'?`${list.length} pilihan`:'—';
      $('#interopResults').setAttribute('aria-labelledby','interopTab'+type[0].toUpperCase()+type.slice(1));
      renderSources();
      if(state.status[type]==='loading'){$('#interopResults').innerHTML='<div class="interop-placeholder">Memuat data dari layanan terkait…</div>';}
      else if(state.status[type]==='error'||state.status[type]==='empty'){$('#interopResults').innerHTML=`<div class="interop-placeholder interop-error"><strong>${state.status[type]==='empty'?'Katalog belum menampilkan pilihan.':`Data ${safe(labels[type])} belum bisa dimuat.`}</strong><p>${safe(state.errors[type]||'Layanan tidak dapat dihubungi.')}</p><button type="button" class="btn btn-outline" id="interopRetry">Muat ulang dari API</button></div>`;}
      else if(!shown.length){$('#interopResults').innerHTML=`<div class="interop-placeholder">${term?'Tidak ada hasil untuk pencarian ini.':'Belum ada pilihan yang tersedia untuk wilayah dan periode tersebut.'}</div>`;}
      else {
        $('#interopResults').innerHTML=shown.map((item,index)=>{
          const id=itemId(type,item),active=chosen(type,id);
          const meta=type==='hotel'?[item.area,item.city].filter(Boolean).join(' · '):type==='wisata'?stringVal(item.city):`${stringVal(item.unitsAvailable,'0')} unit tersedia · ${item.type==='motor'?'Motor':'Mobil'}`;
          const price=type==='transport'?`${money(item.dailyPrice)} / hari`:type==='wisata'?(feeLabel(item.price)?`Tarif API: ${feeLabel(item.price)}`:''):'';
          const subtitle=type==='wisata'&&item.description?String(item.description).slice(0,155):'';
          return `<button type="button" class="interop-option${active?' is-selected':''}" data-interop-pick="${safe(id)}" aria-pressed="${active}">
            <span class="interop-option-number">${String(index+1).padStart(2,'0')}</span>
            <span class="interop-option-detail"><strong>${safe(item.name)}</strong><small>${safe(meta)}</small>${subtitle?`<span class="interop-option-subtitle">${safe(subtitle)}</span>`:''}</span>
            <span class="interop-option-aside">${price?`<b>${safe(price)}</b>`:''}<em>${active?'Dipilih':'Pilih +'}</em></span>
          </button>`;
        }).join('');
      }
      $('#interopMoreWrap').hidden=state.status[type]!=='ready'||list.length<=12||state.showAll;
      $('#interopMore').textContent=`Tampilkan semua ${list.length} pilihan`;
    }
    function renderPlan(){
      $('#interopPlanRegion').textContent=state.region;
      $('#interopPlanDates').textContent=`${state.from} s.d. ${state.to}`;
      const hotel=state.hotels.find(x=>String(x.hotelId)===state.selectedHotel);
      const places=state.selectedWisata.map(id=>state.wisata.find(x=>String(x.destinationId)===id)).filter(Boolean);
      const vehicle=state.transport.find(x=>String(x.id)===state.selectedTransport);
      const sections=[
        {step:'01',name:'Rental',value:vehicle?.name,detail:vehicle?`${money(vehicle.dailyPrice)} / hari · ${vehicle.unitsAvailable} unit tersedia`:'Belum dipilih',type:'transport'},
        {step:'02',name:'Hotel (opsional)',value:hotel?.name,detail:hotel?[hotel.area,hotel.city].filter(Boolean).join(' · '):'Belum dipilih',type:'hotel'},
        {step:'03',name:'Wisata (opsional)',value:places.map(x=>x.name).join(', '),detail:places.length?`${places.length} destinasi dipilih`:'Belum dipilih',type:'wisata'}
      ];
      $('#interopPlanItems').innerHTML=sections.map(x=>`<div class="interop-plan-entry"><span class="interop-entry-number">${x.step}</span><div><small>${safe(x.name)}</small><strong>${safe(x.value||'Belum dipilih')}</strong><p>${safe(x.detail)}</p></div><button type="button" data-interop-go="${x.type}" aria-label="Ubah pilihan ${safe(x.name)}">Ubah</button></div>`).join('');
      const count=(hotel?1:0)+places.length+(vehicle?1:0);
      $('#interopCopy').disabled=count===0;
      $('#interopRentalLink').href=vehicle?itemHref(vehicle,state.from,state.to,false):(state.type==='motor'?'/motor':'/mobil');
      $('#interopCopyInfo').textContent='';
    }
    function selectTab(type){
      if(!['hotel','wisata','transport'].includes(type))return;
      state.tab=type;state.showAll=false;
      $('#interopSearch').value='';
      for(const button of $$('[data-interop-tab]')){
        const active=button.dataset.interopTab===type;
        button.classList.toggle('is-active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
      }
      renderResults();
    }
    // HOTEL_UI_RECOVERY_BEGIN — validated, bounded retry; never invent catalog rows.
    async function loadHotelWithRecovery(url,expectedRegion){
      let lastError=null;
      for(let attempt=0;attempt<3;attempt++){
        try{
          // Query-string retry and no-store prevent stale, transient empty responses.
          const target=attempt?url+'&jt_refresh='+Date.now()+'-'+attempt:url;
          const result=await api(target,{cache:'no-store'});
          if(!Array.isArray(result?.hotels)||typeof result.city!=='string'){
            throw new Error('Respons Hotel tidak sesuai kontrak API JogjaTrans.');
          }
          if(result.city!==expectedRegion){
            throw new Error('API Hotel mengembalikan wilayah berbeda dari '+expectedRegion+'.');
          }
          if(result.total!==undefined&&Number(result.total)!==result.hotels.length){
            throw new Error('Jumlah hotel tidak konsisten dengan isi respons API.');
          }
          if(result.hotels.some(h=>!h||typeof h.hotelId!=='string'||!h.hotelId||
            typeof h.name!=='string'||!h.name||h.city!==expectedRegion)){
            throw new Error('Ada data hotel yang tidak valid atau salah wilayah.');
          }
          if(result.hotels.length)return result;
          lastError=new Error('API JogjaStay mengembalikan 0 hotel untuk '+expectedRegion+
            '. Data tidak ditampilkan agar tidak menyesatkan; gunakan Muat ulang dari API.');
        }catch(e){
          lastError=e;
          if(e.status>=400&&e.status<500&&e.status!==408&&e.status!==429)throw e;
        }
        if(attempt<2)await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));
      }
      throw lastError||new Error('Katalog Hotel belum tersedia.');
    }
    // HOTEL_UI_RECOVERY_END
    async function refresh(){
      const region=$('#interopRegion').value,from=$('#interopFrom').value,to=$('#interopTo').value,type=$('#interopType').value;
      const days=Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1;
      if(!regions.includes(region)||!from||!to||!Number.isInteger(days)||days<1||days>30||from<dayOffset(0)){
        $('#interopFormMessage').textContent='Pilih wilayah dan rentang tanggal yang valid (1–30 hari, tidak di masa lalu).';return;
      }
      $('#interopFormMessage').textContent='';
      if(region!==state.region){state.selectedHotel=null;state.selectedWisata=[];}
      if(from!==state.from||to!==state.to||type!==state.type){state.selectedTransport=null;}
      state.region=region;state.from=from;state.to=to;state.type=type;
      state.status={hotel:'loading',wisata:'loading',transport:'loading'};
      state.hotels=[];state.wisata=[];state.transport=[];state.errors={};state.showAll=false;
      const thisSeq=++sequence;
      renderResults();renderPlan();
      const specs=[
        {type:'hotel',url:'/api/v1/integrations/hotels?city='+encodeURIComponent(region),field:'hotels'},
        {type:'wisata',url:'/api/v1/integrations/wisata?region='+encodeURIComponent(region),field:'destinations'},
        {type:'transport',url:'/api/v1/rentals/vehicles?'+new URLSearchParams({startDate:from,endDate:to,type,withDriver:'false'}),field:'vehicles'}
      ];
      await Promise.all(specs.map(async spec=>{
        // Hotel uses state.hotels (plural), unlike state.wisata/state.transport.
        const collectionKey=spec.type==='hotel'?'hotels':spec.type;
        try{
          const result=spec.type==='hotel'?await loadHotelWithRecovery(spec.url,region):await api(spec.url,{cache:'no-store'});
          if(thisSeq!==sequence)return;
          if(!Array.isArray(result[spec.field]))throw new Error('Format respons layanan tidak sesuai.');
          const values=result[spec.field];
          state[collectionKey]=spec.type==='transport'?values.filter(v=>v.available&&Number(v.unitsAvailable)>0).sort((a,b)=>a.dailyPrice-b.dailyPrice):values;
          if(spec.type==='transport'&&relatedVehicleId&&!state.selectedTransport&&state.transport.some(v=>String(v.id)===relatedVehicleId))state.selectedTransport=relatedVehicleId;
          state.status[spec.type]=state[collectionKey].length?'ready':'empty';
          if(!values.length)state.errors[spec.type]=`${labels[spec.type]} berhasil dihubungi, tetapi tidak mengembalikan pilihan untuk ${region}. Ini bukan berarti layanan tidak memiliki data; periksa filter atau coba muat ulang.`;
          if(spec.type==='hotel'&&!state.hotels.some(x=>String(x.hotelId)===state.selectedHotel))state.selectedHotel=null;
          if(spec.type==='wisata')state.selectedWisata=state.selectedWisata.filter(id=>state.wisata.some(x=>String(x.destinationId)===id));
          if(spec.type==='transport'&&!state.transport.some(x=>String(x.id)===state.selectedTransport))state.selectedTransport=null;
        }catch(e){
          if(thisSeq!==sequence)return;
          state[collectionKey]=[];state.status[spec.type]='error';state.errors[spec.type]=e.message||'Layanan tidak tersedia.';
        }
        renderResults();renderPlan();
      }));
    }
    $('#interopForm').addEventListener('submit',e=>{e.preventDefault();void refresh()});
    $$('#interopRegion, #interopType').forEach(el=>el.addEventListener('change',()=>{void refresh()}));
    $('#interopSearch').addEventListener('input',()=>{state.showAll=false;renderResults()});
    $('#interopResults').addEventListener('click',e=>{
      if(e.target.closest('#interopRetry')){void refresh();return;}
      const button=e.target.closest('[data-interop-pick]');if(!button)return;
      const type=state.tab,id=button.dataset.interopPick;
      if(!getRows(type).some(item=>itemId(type,item)===id))return;
      if(type==='hotel')state.selectedHotel=state.selectedHotel===id?null:id;
      if(type==='wisata'){
        if(state.selectedWisata.includes(id))state.selectedWisata=state.selectedWisata.filter(x=>x!==id);
        else if(state.selectedWisata.length<3)state.selectedWisata=[...state.selectedWisata,id];
        else{$('#interopFormMessage').textContent='Maksimal tiga destinasi dalam satu rencana. Hapus satu pilihan sebelum menambah.';return;}
      }
      if(type==='transport')state.selectedTransport=state.selectedTransport===id?null:id;
      $('#interopFormMessage').textContent='';renderResults();renderPlan();
    });
    const tabButtons=$$('[data-interop-tab]');
    tabButtons.forEach((button,index)=>{
      button.addEventListener('click',()=>selectTab(button.dataset.interopTab));
      button.addEventListener('keydown',event=>{
        if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
        event.preventDefault();
        const next=event.key==='Home'?0:event.key==='End'?tabButtons.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabButtons.length)%tabButtons.length;
        tabButtons[next].focus();selectTab(tabButtons[next].dataset.interopTab);
      });
    });
    $('#interopMore').addEventListener('click',()=>{state.showAll=true;renderResults()});
    $('#interopPlanItems').addEventListener('click',e=>{
      const btn=e.target.closest('[data-interop-go]');if(!btn)return;
      selectTab(btn.dataset.interopGo);document.querySelector('.interop-explore')?.scrollIntoView({behavior:'smooth',block:'start'});
    });
    $('#interopClear').addEventListener('click',()=>{
      state.selectedHotel=null;state.selectedWisata=[];state.selectedTransport=null;
      $('#interopCopyFallback').hidden=true;renderResults();renderPlan();
    });
    $('#interopCopy').addEventListener('click',async()=>{
      const hotel=state.hotels.find(x=>String(x.hotelId)===state.selectedHotel);
      const spots=state.selectedWisata.map(id=>state.wisata.find(x=>String(x.destinationId)===id)).filter(Boolean);
      const vehicle=state.transport.find(x=>String(x.id)===state.selectedTransport);
      const lines=[
        'PILIHAN LAYANAN TERHUBUNG JOGJATRANS',`Wilayah: ${state.region}`,`Periode rental: ${state.from} s.d. ${state.to}`,
        `Hotel (JogjaStay): ${hotel?hotel.name+' ['+hotel.hotelId+']':'Belum dipilih'}`,
        `Destinasi (Wisata Jogja): ${spots.map(x=>x.name+' ['+x.destinationId+']').join(', ')||'Belum dipilih'}`,
        `Kendaraan (JogjaTrans): ${vehicle?vehicle.name+' ['+vehicle.id+']':'Belum dipilih'}`,
        ...(vehicle?[`Tarif rental: ${money(vehicle.dailyPrice)} per hari`,`Perkiraan total rental: ${money(vehicle.totalPrice)}`]:[]),
        'Catatan: Rencana ini bukan reservasi. Periksa ketersediaan dan tarif akhir pada masing-masing layanan.'
      ];
      const text=lines.join('\n');
      try{await navigator.clipboard.writeText(text);$('#interopCopyInfo').textContent='Rencana tersalin. Kamu bisa membagikannya atau menyimpannya.';$('#interopCopyFallback').hidden=true;}
      catch{const area=$('#interopCopyFallback');area.hidden=false;area.value=text;area.focus();area.select();$('#interopCopyInfo').textContent='Salin teks rencana dari kotak di bawah.';}
    });
    selectTab(relatedVehicleId?'hotel':'transport');renderPlan();void refresh();
  }

  function login(){
    document.title='Masuk Staf | JogjaTrans';
    main.innerHTML=`<section class="page-body"><div class="container"><div class="login-layout"><div class="login-art"><span class="eyebrow light">AREA PENGELOLA</span><h2>Satu tempat untuk mengelola perjalanan yang lebih tertata.</h2><p>Halaman internal JogjaTrans. Akses hanya untuk staf yang memiliki kredensial sah.</p></div><div class="login-form"><span class="eyebrow">JOGJATRANS STAFF</span><h1>Masuk ke akun staf</h1><p class="form-hint">Akses dashboard memerlukan kata sandi staf yang telah diatur secara aman pada Cloudflare.</p><form id="loginForm"><label class="field">Nama pengguna<input required name="username" autocomplete="username" placeholder="Nama pengguna"></label><label class="field">Kata sandi<input required type="password" name="password" minlength="12" autocomplete="current-password" placeholder="Kata sandi staf"></label><button class="btn btn-block" type="submit">Masuk Dashboard ↗</button><p id="loginMessage" role="status" class="form-status"></p></form><p class="form-hint" style="margin-top:20px">Belum memiliki akses? Hubungi pengelola aplikasi. Tidak ada akun demo dengan kata sandi bawaan.</p></div></div></div></section>`;
    $('#loginForm').addEventListener('submit',async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget).entries()),btn=$('#loginForm button');btn.disabled=true;$('#loginMessage').textContent='Memeriksa akun…';try{await api('/api/v1/staff/login',{method:'POST',body:JSON.stringify(f)});location.href='/staff'}catch(err){btn.disabled=false;$('#loginMessage').textContent=err.message}});
  }
  async function dashboard(){
    document.title='Dashboard Staf | JogjaTrans';
    const staffNav=$('#mainNav a[data-nav="login"]');if(staffNav){staffNav.href='/staff';staffNav.textContent='Dashboard Staf'}
    main.innerHTML=pageIntro('Dashboard Staf','Kelola reservasi, ketersediaan kendaraan, dan komunikasi pelanggan.','AREA PENGELOLA')+'<section class="page-body"><div class="container" id="dashboardRoot">Memeriksa akses staf…</div></section>';
    try{
      const data=await api('/api/v1/staff/summary');
      const root=$('#dashboardRoot');
      const recent=(data.recent||[]).slice().sort((a,b)=>({recorded:0,contacted:1,confirmed:2,cancelled:3}[a.status]??4)-({recorded:0,contacted:1,confirmed:2,cancelled:3}[b.status]??4));
      const adminMessage=b=>'Halo '+b.customerName+', saya admin JogjaTrans. Kami ingin menindaklanjuti reservasi '+b.bookingId+' ('+b.vehicleId+'). Apakah ada waktu untuk mengonfirmasi detail penyewaan?';
      const customerWa=b=>{
        let phone=String(b.customerPhone||'').replace(/\D/g,'');
        if(phone.startsWith('0'))phone='62'+phone.slice(1);
        if(!/^62\d{8,13}$/.test(phone))return '';
        return 'https://wa.me/'+phone+'?text='+encodeURIComponent(adminMessage(b));
      };
      const controls=b=>{
        const canEdit=['recorded','contacted','confirmed'].includes(b.status);
        const link=customerWa(b);
        const allowed={
          recorded:['recorded','contacted','confirmed','cancelled'],
          contacted:['contacted','confirmed','cancelled'],
          confirmed:['confirmed','cancelled'],
          cancelled:['cancelled']
        }[b.status]||[b.status];
        const options=allowed.map(status=>`<option value="${safe(status)}"${status===b.status?' selected':''}>${safe(STATUS_LABEL[status]||status)}</option>`).join('');
        const disabled=canEdit?'':' disabled';
        return `<div class="staff-booking-actions">
          ${link?`<a class="staff-wa staff-contact-button" href="${safe(link)}" target="_blank" rel="noopener noreferrer">Hubungi WhatsApp ↗</a>`:'<span class="staff-contact-unavailable">Nomor WhatsApp tidak valid</span>'}
          <div class="staff-status-edit"><label for="status-${safe(b.bookingId)}">Status reservasi
          <select id="status-${safe(b.bookingId)}" aria-label="Status ${safe(b.bookingId)}" data-status="${safe(b.bookingId)}"${disabled}>${options}</select></label>
          <button type="button" class="btn btn-sm" data-save="${safe(b.bookingId)}"${disabled}>Simpan status</button></div>
        </div>`;
      };
      const stat=(label,value)=>`<div class="stat-card"><small>${safe(label)}</small><strong>${value}</strong></div>`;
      root.innerHTML=`<div class="staff-header"><div><span class="eyebrow">AKUN STAF</span><h2>Halo, ${safe(data.username)}</h2></div><div class="staff-header-actions"><button class="btn btn-outline btn-sm" id="logoutButton">Keluar</button></div></div>
        <div class="dashboard-stats">${stat('Reservasi rental',safe(data.rentalBookings))}${stat('Booking aktif',safe(data.activeBookings))}${stat('Nilai booking aktif',money(data.activeBookingValue))}${stat('Nilai booking dikonfirmasi',money(data.confirmedBookingValue))}${stat('Model kendaraan',safe(data.vehicleModels))}</div>
        <p class="staff-finance-note">Nilai booking adalah total tagihan yang tercatat, <strong>bukan pembayaran yang sudah diterima</strong>.</p>
        <div class="staff-workspace-tabs" role="tablist" aria-label="Menu kerja admin">
          <button type="button" role="tab" aria-controls="staffReservations" aria-selected="true" class="staff-tab is-active" id="staffTabBookings" data-staff-tab="bookings">Reservasi <span>${safe(data.rentalBookings)}</span></button>
          <button type="button" role="tab" aria-controls="staffInventory" aria-selected="false" class="staff-tab" id="staffTabInventory" data-staff-tab="inventory">Inventaris <span>${safe(data.vehicleModels)}</span></button>
        </div>
        <section class="panel staff-reservations-panel" id="staffReservations" role="tabpanel" aria-labelledby="staffTabBookings">
          <div class="staff-bookings-head">
            <div><span class="eyebrow">RESERVASI RENTAL</span><h2>Verifikasi reservasi</h2><p class="form-hint">Periksa pesanan, hubungi pelanggan lewat WhatsApp bila perlu, lalu tetapkan status. Perubahan dapat dilihat pelanggan di Cek Booking.</p></div>
            <label class="field staff-booking-filter">Tampilkan status<select id="staffBookingFilter"><option value="all">Semua status</option><option value="recorded">Menunggu verifikasi</option><option value="contacted">Sedang dikonfirmasi</option><option value="confirmed">Dikonfirmasi</option><option value="cancelled">Dibatalkan</option></select></label>
          </div>
          <p id="staffUpdateMessage" role="status" class="form-status"></p>
          <p id="staffBookingsVisible" class="staff-bookings-count" role="status"></p>
          <div class="staff-booking-list" id="staffBookingsList">
          ${recent.map(b=>`<article class="staff-booking-card" data-booking-status="${safe(b.status)}">
            <header class="staff-booking-card-head"><div><small>KODE RESERVASI</small><strong>${safe(b.bookingId)}</strong></div><span class="status-tag">${safe(STATUS_LABEL[b.status]||b.status)}</span></header>
            <div class="staff-booking-facts">
              <div><small>PEMESAN</small><strong>${safe(b.customerName)}</strong></div>
              <div><small>KENDARAAN</small><strong>${safe(b.vehicleId.replaceAll('_',' '))}</strong></div>
              <div><small>PERIODE SEWA</small><strong>${safe(b.startDate)} – ${safe(b.endDate)}</strong></div>
              <div><small>TOTAL TAGIHAN</small><strong>${money(b.totalPrice)}</strong></div>
            </div>
            ${controls(b)}
          </article>`).join('')||'<div class="staff-booking-empty">Belum ada reservasi rental.</div>'}
          </div>
          <p class="staff-booking-limit">Menampilkan maksimal 20 reservasi terbaru. Riwayat lebih lama belum tersedia di dashboard ini.</p>
        </section>
        <section class="panel staff-inventory-panel" id="staffInventory" role="tabpanel" aria-labelledby="staffTabInventory" hidden><div class="staff-inventory-head"><div><span class="eyebrow">INVENTARIS</span><h2>Stok & harga kendaraan</h2><p class="form-hint">Stok tersedia dihitung berdasarkan tanggal yang dipilih. Perubahan stok berlaku untuk seluruh tanggal berikutnya.</p></div></div>
        <div class="staff-inventory-filters"><label class="field">Mulai<input id="inventoryStart" type="date" min="${safe(dayOffset(0))}" value="${safe(startInit)}"></label><label class="field">Selesai<input id="inventoryEnd" type="date" min="${safe(dayOffset(0))}" value="${safe(endInit)}"></label><label class="field">Jenis<select id="inventoryType"><option value="all">Semua kendaraan</option><option value="mobil">Mobil</option><option value="motor">Motor</option></select></label><label class="field">Cari kendaraan<input id="inventorySearch" placeholder="Nama / kode model" autocomplete="off"></label><button class="btn" type="button" id="inventoryLoad">Tampilkan stok</button></div>
        <p id="inventoryInfo" role="status" class="form-status">Memuat inventaris…</p><div id="inventoryTotals" class="staff-inventory-totals"></div><div class="table-wrap"><table class="data-table staff-inventory-table"><thead><tr><th>MODEL</th><th>HARGA / HARI</th><th>STOK</th><th>TERBOOKING</th><th>SISA</th><th>UBAH STOK</th></tr></thead><tbody id="inventoryRows"></tbody></table></div></section>`;
      $$('#dashboardRoot [data-save]').forEach(btn=>btn.addEventListener('click',async()=>{
        const id=btn.dataset.save;
        const chosen=$$('#dashboardRoot [data-status]').find(s=>s.dataset.status===id)?.value;
        const feedback=$('#staffUpdateMessage');
        if(!chosen||chosen===recent.find(b=>b.bookingId===id)?.status){feedback.textContent='Pilih status yang berbeda dari status saat ini.';return}
        if(chosen==='cancelled'&&!confirm('Batalkan reservasi '+id+'? Unit pada tanggal terkait akan dilepaskan.'))return;
        btn.disabled=true;feedback.textContent='Menyimpan status…';
        try{await api('/api/v1/staff/bookings/'+encodeURIComponent(id)+'/status',{method:'POST',body:JSON.stringify({status:chosen})});notice('Status booking diperbarui');await dashboard()}
        catch(e){btn.disabled=false;feedback.textContent=e.message}
      }));
      $('#logoutButton').addEventListener('click',async()=>{try{await api('/api/v1/staff/logout',{method:'POST',body:'{}'});location.href='/login'}catch(e){notice(e.message)}});
      let inventory=[];
      const renderInventory=()=>{
        const term=$('#inventorySearch').value.toLowerCase().trim(),type=$('#inventoryType').value;
        const filtered=inventory.filter(v=>(type==='all'||v.type===type)&&(!term||(v.name+' '+v.id).toLowerCase().includes(term)));
        $('#inventoryRows').innerHTML=filtered.map(v=>`<tr><td><strong>${safe(v.name)}</strong><small class="staff-model-code">${safe(v.id)}</small></td><td><strong>${money(v.dailyPrice)}</strong>${v.driverDailyPrice?`<small class="staff-model-code">+ Sopir ${money(v.driverDailyPrice)}/hari</small>`:''}</td><td>${safe(v.stock)}</td><td>${safe(v.unitsBooked)}</td><td><strong class="${v.unitsAvailable?'':'staff-out-of-stock'}">${safe(v.unitsAvailable)}</strong></td><td><div class="staff-stock-control"><input aria-label="Stok ${safe(v.name)}" data-stock-input="${safe(v.id)}" type="number" min="0" max="999" step="1" value="${safe(v.stock)}"><button class="btn btn-sm" type="button" data-stock-save="${safe(v.id)}">Simpan</button></div></td></tr>`).join('')||'<tr><td colspan="6">Tidak ada kendaraan sesuai filter.</td></tr>';
        $$('#inventoryRows [data-stock-save]').forEach(btn=>btn.addEventListener('click',async()=>{
          const id=btn.dataset.stockSave,input=$$('#inventoryRows [data-stock-input]').find(i=>i.dataset.stockInput===id);
          const model=inventory.find(v=>v.id===id),next=Number(input?.value);
          if(!model||!Number.isInteger(next)||next<0||next>999){$('#inventoryInfo').textContent='Masukkan stok bulat 0–999.';return}
          if(next===model.stock){$('#inventoryInfo').textContent='Stok tidak berubah.';return}
          if(!confirm(`Ubah stok ${model.name} dari ${model.stock} menjadi ${next} unit?`))return;
          btn.disabled=true;$('#inventoryInfo').textContent='Menyimpan stok…';
          try{await api('/api/v1/staff/inventory/'+encodeURIComponent(id),{method:'POST',body:JSON.stringify({stock:next})});notice('Stok berhasil diperbarui');await loadInventory()}
          catch(e){btn.disabled=false;$('#inventoryInfo').textContent=e.message}
        }));
      };
      const loadInventory=async()=>{
        const start=$('#inventoryStart').value,end=$('#inventoryEnd').value;
        $('#inventoryInfo').textContent='Memuat stok kendaraan…';
        try{
          const data=await api('/api/v1/staff/inventory?'+new URLSearchParams({startDate:start,endDate:end}));
          inventory=data.vehicles||[];
          $('#inventoryInfo').textContent=`${data.totalModels} model • ${data.totalUnits} unit total • ${data.bookedUnits} terbooking • ${data.availableUnits} tersedia pada periode ini`;
          $('#inventoryTotals').textContent='Sisa unit adalah stok total dikurangi reservasi yang bertabrakan tanggal.';
          renderInventory();
        }catch(e){$('#inventoryInfo').textContent=e.message;$('#inventoryRows').innerHTML=''}
      };
      $('#inventoryLoad').addEventListener('click',loadInventory);
      $('#inventorySearch').addEventListener('input',renderInventory);
      $('#inventoryType').addEventListener('change',renderInventory);
      /* JOGJATRANS_V7_ADMIN_TABS */
      const activateStaffTab=view=>{
        const isInventory=view==='inventory';
        $('#staffInventory').hidden=!isInventory;
        $('#staffReservations').hidden=isInventory;
        $$('#dashboardRoot [data-staff-tab]').forEach(button=>{
          const active=button.dataset.staffTab===view;
          button.classList.toggle('is-active',active);
          button.setAttribute('aria-selected',String(active));
          button.tabIndex=active?0:-1;
        });
        if(isInventory&&!inventory.length)void loadInventory();
      };
      const tabButtons=$$('#dashboardRoot [data-staff-tab]');
      tabButtons.forEach((button,index)=>{
        button.addEventListener('click',()=>activateStaffTab(button.dataset.staffTab));
        button.addEventListener('keydown',event=>{
          if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
          event.preventDefault();
          const next=event.key==='Home'?0:event.key==='End'?tabButtons.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabButtons.length)%tabButtons.length;
          tabButtons[next].focus();activateStaffTab(tabButtons[next].dataset.staffTab);
        });
      });
      const filterBookings=()=>{
        const filter=$('#staffBookingFilter').value;
        let visible=0;
        $$('#staffBookingsList [data-booking-status]').forEach(card=>{
          const match=filter==='all'||card.dataset.bookingStatus===filter;
          card.hidden=!match;
          if(match)visible++;
        });
        $('#staffBookingsVisible').textContent=visible+' reservasi ditampilkan';
      };
      $('#staffBookingFilter').addEventListener('change',filterBookings);
      filterBookings();
      activateStaffTab('bookings');
    }catch(e){$('#dashboardRoot').innerHTML=`<div class="empty-state"><h3>${e.status===401?'Akses staf diperlukan.':'Dashboard gagal dimuat.'}</h3><p>${safe(e.message)}</p>${buttonLink('Masuk Staf','/login')}</div>`}
  }

  const routes={'/':home,'/mobil':()=>catalog('mobil'),'/motor':()=>catalog('motor'),'/kendaraan':details,'/reservasi':booking,'/cek-booking':lookup,'/layanan':services,'/login':login,'/staff':dashboard};
  (routes[routePath]||(()=>{main.innerHTML=pageIntro('Halaman tidak ditemukan','Alamat yang kamu cari tidak tersedia.')+`<section class="page-body"><div class="container">${buttonLink('Kembali ke Beranda','/')}</div></section>`}))();
})();
