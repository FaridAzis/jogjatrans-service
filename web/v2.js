/* JogjaTrans V2 — frontend tanpa framework. Backend tetap Rust + D1. */
'use strict';
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const PARTNER_APPS = Object.freeze({
    hotel: location.hostname === 'jogjatrans-interop-02.jogjawisata.workers.dev'
      ? 'https://jogjastay-interop-02.jogjawisata.workers.dev/'
      : 'https://jogjastay-hotel-service.jogjawisata.workers.dev/',
    wisata: 'https://jogjawisata-service.vercel.app/',
    itinerary: 'https://jogjatrip-itinerary.azzahraghania110.workers.dev/',
  });
  const main = $('#main');
  const money = value => 'Rp' + Number(value || 0).toLocaleString('id-ID');
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const localDate = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10);
  const dayOffset = n => {const d = new Date();d.setDate(d.getDate()+n);return localDate(d)};
  const validDate = s => typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s+'T00:00:00Z')) && new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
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
    if(!res.ok){const error = new Error(data.message || 'Layanan tidak dapat dihubungi.');error.status=res.status;error.code=data.code;throw error;}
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
  const WHATSAPP_ADMIN_NUMBER=''; // Set only to a verified, service-owned contact number.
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
    main.innerHTML=`<section class="home-hero"><div class="container hero-grid"><div class="hero-copy"><span class="eyebrow light">RENTAL MOBIL & MOTOR</span><h1>Jelajah Jogja,<br><em>sesukamu.</em></h1><p>Pilih mobil atau motor, tentukan tanggal sewa, dan lihat biaya sebelum memesan.</p><div class="hero-actions">${buttonLink('Jelajahi Rental Mobil','/mobil','btn btn-ivory')}${buttonLink('Cari Rental Motor','/motor','btn btn-outline btn-ivory')}</div></div><div class="hero-visual"><div class="hero-arch"></div><div class="hero-photo" id="heroPhoto"><span class="photo-fallback">JogjaTrans</span></div><div class="hero-stamp"><small>YOGYAKARTA, INDONESIA</small><strong>Mobil & motor</strong></div><span class="hero-kicker">RENTAL YOGYAKARTA</span></div></div></section>
    <div class="container search-overlap"><div class="search-panel"><div class="search-panel-head"><strong>Cari kendaraan untuk perjalananmu</strong><small>Atur tanggal dan langsung jelajahi pilihan.</small></div><form class="search-bar" id="quickSearch"><label class="field">Kendaraan<select name="type"><option value="mobil">Rental Mobil</option><option value="motor">Rental Motor</option></select></label><label class="field">Kategori<select name="category" id="quickCategory"><option value="all">Semua kategori</option></select></label><label class="field">Mulai sewa<input name="startDate" type="date" required value="${safe(startInit)}" min="${dayOffset(0)}"></label><label class="field">Selesai sewa<input name="endDate" type="date" required value="${safe(endInit)}" min="${dayOffset(0)}"></label><button class="btn" type="submit">Cari Kendaraan ↗</button></form></div></div>
    <section class="section"><div class="container"><div class="section-heading"><div><span class="eyebrow">SESUAI RENCANA PERJALANAN</span><h2 class="section-title">Pilih jenis kendaraan</h2></div><p>Temukan motor, mobil keluarga, atau kendaraan premium sesuai kebutuhan.</p></div><div class="category-grid"><a class="category-card" href="/motor?category=matic"><span class="category-icon">◇</span><span class="arrow">↗</span><div><h3>Motor Matic</h3><p>Praktis untuk berkeliling kota</p></div></a><a class="category-card" href="/motor?category=maxi"><span class="category-icon">◉</span><span class="arrow">↗</span><div><h3>Motor Maxi</h3><p>Nyaman untuk perjalanan lebih jauh</p></div></a><a class="category-card" href="/mobil?category=mpv"><span class="category-icon">▣</span><span class="arrow">↗</span><div><h3>Mobil Keluarga</h3><p>Ruang lega untuk keluarga</p></div></a><a class="category-card" href="/mobil?category=premium"><span class="category-icon">✧</span><span class="arrow">↗</span><div><h3>Mobil Premium</h3><p>Kenyamanan untuk berbagai agenda</p></div></a></div></div></section>
    <section class="section paper-section"><div class="container"><div class="section-heading"><div><span class="eyebrow">PILIHAN ARMADA</span><h2 class="section-title">Mobil pilihan</h2></div>${buttonLink('Lihat Semua Mobil','/mobil','btn btn-outline btn-sm')}</div><div class="vehicle-grid" id="featuredVehicles"><div class="empty-state"><p>Memuat armada pilihan…</p></div></div></div></section>
    <section class="section"><div class="container editorial"><div class="editorial-visual"><span class="watermark">JT</span><span class="caption-box">Dari Malioboro,<br>sampai ke mana pun.</span></div><div class="editorial-copy"><span class="eyebrow">DIBUAT UNTUK JOGJA</span><h2 class="section-title">Sewa sesuai kebutuhan</h2><p>Pilih kendaraan dan periode sewa. Biaya rental dan tambahan sopir ditampilkan sebelum kamu memesan.</p><div class="feature-list"><div class="feature-line"><span class="feature-number">01</span><div><strong>Pilihan sesuai kebutuhan</strong><small>Motor harian, mobil keluarga, SUV, hingga rombongan.</small></div></div><div class="feature-line"><span class="feature-number">02</span><div><strong>Harga dan durasi jelas</strong><small>Perhitungan berdasarkan hari sewa dan opsi sopir untuk mobil.</small></div></div><div class="feature-line"><span class="feature-number">03</span><div><strong>Pemesanan mudah dicek</strong><small>Cek status kapan saja dengan kode booking dan nomor HP pemesan.</small></div></div></div>${buttonLink('Mulai Jelajah','/mobil')}</div></div></section>
    <section class="section paper-section"><div class="container"><div class="section-heading"><div><span class="eyebrow">TIGA LANGKAH MUDAH</span><h2 class="section-title">Cara memesan</h2></div></div><div class="steps-grid"><div class="step-card"><span class="step-num">01</span><h3>Pilih kendaraan</h3><p>Jelajahi kategori mobil atau motor dan tentukan kendaraan yang paling cocok.</p></div><div class="step-card"><span class="step-num">02</span><h3>Tentukan periode</h3><p>Isi tanggal sewa, periksa harga, dan pilih lepas kunci atau sopir untuk mobil.</p></div><div class="step-card"><span class="step-num">03</span><h3>Pesan kendaraan</h3><p>Dapatkan kode booking, lalu cek status reservasi memakai nomor HP pemesan.</p></div></div></div></section>
    <section class="section-tight"><div class="container"><div class="cta-banner"><div><span class="eyebrow light">HOTEL & WISATA</span><h2>Butuh hotel atau tiket wisata?</h2><p>Sesudah memesan kendaraan, temukan hotel dan tempat wisata sesuai wilayah tujuan. Lanjutkan pemesanan langsung di aplikasi mitra.</p></div>${buttonLink('Pilih Rental Mobil','/mobil','btn btn-ivory')}</div></div></section>`;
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
  // Saved add-on interests are optional, scoped to this already-created rental.
  // Hotel and Wisata bookings/payments remain on their own provider services.
  // One safe handoff contract for both the confirmation page and later booking lookup.
  // Never include customer identity, booking credential, or payment data in partner URLs.
  function providerOfferUrl(kind,id,from,to,region){
    const validDay=validDate;
    if(kind!=='hotel'&&kind!=='wisata')return null;
    const resource=String(id??'').trim();
    if(kind==='hotel'?!/^[A-Za-z0-9_-]{1,60}$/.test(resource):!/^[1-9]\d{0,14}$/.test(resource))return null;
    const target=new URL(PARTNER_APPS[kind]);
    if(kind==='hotel'){
      target.searchParams.set('hotelId',resource);
      if(validDay(from)&&validDay(to)&&to>=from){
        const checkout=new Date(Date.parse(to+'T00:00:00Z')+86400000).toISOString().slice(0,10);
        target.searchParams.set('checkIn',from);target.searchParams.set('checkOut',checkout);
      }
    }else{
      target.searchParams.set('destinationId',resource);
      if(validDay(from))target.searchParams.set('visitDate',from);
      // Wisata SPA routes details by hash, not by destinationId query alone.
      target.hash='/wisata/'+resource;
    }
    const allowed=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
    if(allowed.includes(region))target.searchParams.set('region',region);
    return target.href;
  }
  // Optional direct checkout. No requests are made unless the server exposes
  // the approved provider and its authenticated capability probe succeeds.
  // Origin basket is separate from the legacy partner handoff.
  function renderOriginReceipt(root,data,reconcile,refund,review,cancel){
    const order=data?.order;if(!order)throw Error('Status keranjang belum dapat dipastikan.');
    const receipt=root.closest('.success-pane')?.querySelector('.booking-receipt-details');
    if(receipt&&order.paymentState==='paid'){const state=receipt.querySelector('.booking-payment-pending');if(state)state.textContent=data.status==='CANCELLED'?'Rental dibatalkan · lihat refund':'Pembayaran rental tercatat · simulasi JogjaTrans';const method=receipt.querySelector('.booking-receipt-fact:nth-of-type(3) strong');if(method)method.textContent='Simulasi di awal melalui JogjaTrans';}
    const complete=data.status==='CONFIRMED'&&order.paymentState==='paid'&&data.addons.every(x=>x.state==='CONFIRMED'&&x.paymentState==='paid'&&x.voucherCode);
    root.innerHTML='<span class="eyebrow">INVOICE SIMULASI</span><h2>'+ (data.status==='CANCELLED'?'Pesanan dibatalkan':complete?'Seluruh layanan terkonfirmasi':order.paymentState==='paid'?'Pembayaran tercatat · layanan belum lengkap':'Pesanan belum dibayar')+'</h2><p>Status keranjang: '+safe(data.status)+'</p><div class="summary-row"><span>Rental kendaraan</span><strong>'+money(order.rentalTotal)+'</strong></div>'+data.addons.map(x=>'<div class="summary-row"><span>'+safe(x.name||x.provider)+'<small> · '+safe(x.state)+' · '+safe(x.paymentState)+(x.state==='CONFIRMED'&&x.paymentState==='paid'&&x.voucherCode?' · Bukti pemesanan '+safe(x.voucherCode):'')+'</small></span><strong>'+money(x.totalPrice)+'</strong></div>').join('')+'<div class="summary-total"><span>Total simulasi</span><strong>'+money(order.totalPrice)+'</strong></div><p>Alokasi terverifikasi: '+money(order.allocatedTotal)+' · Menunggu: '+money(order.pendingAllocation)+'</p>'+(order.paymentReference?'<p>Referensi pembayaran: '+safe(order.paymentReference)+'</p>':'')+'<p class="form-hint">Pembayaran simulasi tidak berarti penugasan kendaraan sudah dikonfirmasi staf.</p>'+(!complete&&data.status!=='CANCELLED'?'<p>Jangan membuat pembayaran baru untuk pesanan yang belum pasti.</p>':'')+(!complete&&reconcile&&order.recoveryAvailable&&!['REVIEW_REQUIRED','CANCELLED'].includes(data.status)?'<button type="button" class="btn btn-outline" data-origin-reconcile>Periksa status provider</button>':'');
    if(order.refundedTotal>0){const note=document.createElement('p');note.textContent='Refund simulasi: '+money(order.refundedTotal)+' · Neto dibayar: '+money(order.netPaid);root.append(note);}
    for(const item of data.addons.filter(i=>i.refund)){const note=document.createElement('p');note.textContent='Refund '+item.name+': '+money(item.refund.amount)+' · '+item.refund.reference;root.append(note);}
    if(review&&data.status==='REVIEW_REQUIRED'&&order.paymentState==='unpaid'&&order.reviewToken){
      const note=document.createElement('p');note.textContent='Belum dibayar. '+data.addons.map(x=>(x.name||x.provider)+': '+money(x.totalPrice)+(Number.isSafeInteger(x.observedTotalPrice)?' → '+money(x.observedTotalPrice):'')+' · '+(x.errorCode==='NOT_AVAILABLE'?'Tidak tersedia':x.errorCode==='OFFER_CHANGED'?'Harga berubah':x.errorCode||x.state)).join(' | ');root.append(note);
      const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent='Tinjau ulang / lanjut tanpa add-on';root.append(b);b.onclick=()=>{b.disabled=true;void review(data);};
    }
    const cancellable=data.addons.filter(i=>i.cancelEligible===true);
    if(cancel&&(cancellable.length||order.cancelAllEligible)){
      const section=document.createElement('section');section.className='panel';const note=document.createElement('p');note.textContent=order.paymentState==='unpaid'?'Batalkan pesanan yang belum dibayar. Tidak ada dana atau refund.':'Pembatalan simulasi. Refund add-on mengikuti kebijakan provider dan diverifikasi setelah pembatalan.';section.append(note);
      const picks=[];
      for(const line of cancellable){const label=document.createElement('label');label.className='field';const cb=document.createElement('input');cb.type='checkbox';label.append(cb,document.createTextNode((line.name||line.provider)+' · '+money(line.totalPrice)+(line.cancellationState?' · '+line.cancellationState:'')));section.append(label);picks.push({cb,line});}
      const action=async(btn,all,ids)=>{btn.disabled=true;try{renderOriginReceipt(root,await cancel(all,ids),reconcile,refund,review,cancel);}catch(e){notice(e.message);btn.disabled=false;}};
      if(picks.length){const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent='Batalkan layanan terpilih';b.onclick=()=>{const ids=picks.filter(x=>x.cb.checked).map(x=>x.line.itemId);if(ids.length&&confirm('Batalkan layanan terpilih? Refund sesuai kebijakan provider.'))void action(b,false,ids);};section.append(b);}
      if(order.cancelAllEligible){const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent='Batalkan seluruh pesanan';const estimate=document.createElement('p');estimate.textContent=order.paymentState==='unpaid'?'Belum ada pembayaran. Stok rental akan dilepaskan.':'Estimasi refund rental: '+money(order.primaryRefundEstimate)+'. Refund add-on sesuai kebijakan provider.';section.append(estimate,b);b.onclick=()=>{if(confirm(order.paymentState==='unpaid'?'Batalkan pesanan yang belum dibayar? Tidak ada refund.':'Batalkan rental dan seluruh layanan tersisa? Estimasi refund rental '+money(order.primaryRefundEstimate)+'.'))void action(b,true,[]);};}
      root.append(section);
    }
    const refundable=data.addons.filter(i=>i.refundEligible===true);
    if(refund&&refundable.length){const b=document.createElement('button');b.type='button';b.className='btn btn-outline';b.textContent='Refund simulasi layanan gagal';root.append(b);b.onclick=async()=>{if(!confirm('Catat refund simulasi layanan gagal yang tidak teralokasi? Layanan terkonfirmasi tetap berlaku.'))return;b.disabled=true;try{renderOriginReceipt(root,await refund(refundable.map(i=>i.itemId)),reconcile,refund,review,cancel);}catch(e){notice(e.message);b.disabled=false;}};}
    const btn=root.querySelector('[data-origin-reconcile]');if(btn)btn.onclick=async()=>{btn.disabled=true;try{renderOriginReceipt(root,await reconcile(),reconcile,refund,review,cancel);}catch(e){notice(e.message);btn.disabled=false;}};
  }
  async function loadOriginAddons(root,result,previous=null){
    const anchor=root.querySelector('#rentalPartnerOffers');if(!anchor||!result.accessToken)return;
    const base='/api/v1/rentals/bookings/'+encodeURIComponent(result.bookingId),headers={'X-Booking-Token':result.accessToken};
    const providers=(result.directBookingProviders||[]).filter(x=>x==='hotel'||x==='wisata');
    const request=(provider,directAction,extra={})=>api(base+'/options',{method:'POST',headers,body:JSON.stringify({provider,directAction,...extra})});
    const reconcile=()=>api(base+'/origin-reconcile',{method:'POST',headers});
    const refund=itemIds=>api(base+'/origin-refund',{method:'POST',headers,body:JSON.stringify({consent:true,itemIds})});
    const review=data=>loadOriginAddons(root,result,data);
    const cancel=(all,itemIds)=>api(base+(all?'/origin-cancel-all':'/origin-cancel'),{method:'POST',headers,body:JSON.stringify(all?{consent:true,cancelAll:true}:{consent:true,itemIds})});
    const selected=[];let busy=false,frozen=false,catalogPending=false,catalogBaseline=null,catalogGeneration=0,retryFrom=null;
    const clearCatalogOffers=[];
    anchor.innerHTML='<div class="rental-partner-head"><span class="eyebrow">CHECKOUT GABUNGAN</span><h2>Lengkapi perjalananmu</h2><p>Rental telah tercatat, belum dibayar. Pilih hingga enam layanan tambahan sebelum satu pembayaran simulasi.</p></div><div id="originProviders"></div><div class="panel" id="originReview"><h3>Ringkasan pesanan</h3><div id="originItems"></div><div class="summary-total"><span>Total simulasi</span><strong id="originTotal"></strong></div><label class="field" id="originEmailWrap" hidden>Email penerima tiket<input id="originEmail" type="email" maxlength="120" autocomplete="email"></label><label class="field"><span><input type="checkbox" id="originConsent"> Saya menyetujui pembayaran simulasi di awal (bukan saat serah terima) dan pengiriman nama serta kontak yang diperlukan kepada provider terpilih.</span></label><p class="form-hint">Tidak ada transfer uang nyata. Pembatalan sebelum bayar tanpa biaya. Setelah pembayaran, refund rental yang memenuhi syarat mengikuti kebijakan provider; refund add-on mengikuti provider masing-masing. Rental mandiri tanpa checkout gabungan tetap dibayar saat serah terima.</p><button type="button" id="originPay" class="btn btn-block" disabled>Review &amp; bayar simulasi sekarang</button><p id="originMessage" class="form-status" role="status"></p></div>';
    const list=anchor.querySelector('#originItems'),total=anchor.querySelector('#originTotal'),pay=anchor.querySelector('#originPay'),msg=anchor.querySelector('#originMessage'),consent=anchor.querySelector('#originConsent'),email=anchor.querySelector('#originEmail'),emailWrap=anchor.querySelector('#originEmailWrap');
    const render=()=>{
      list.innerHTML='<div class="summary-row"><span>Rental kendaraan</span><strong>'+money(result.totalPrice)+'</strong></div>'+selected.map((x,i)=>'<div class="summary-row"><span>'+safe(x.name)+'<small> · '+safe(x.startDate)+' – '+safe(x.endDate)+'</small></span><strong>'+money(x.totalPrice)+'</strong><button type="button" class="btn btn-outline btn-sm" data-origin-remove="'+i+'">Hapus</button></div>').join('');
      total.textContent=money(result.totalPrice+selected.reduce((n,x)=>n+x.totalPrice,0));emailWrap.hidden=!selected.some(x=>x.provider==='wisata');
      pay.disabled=busy||catalogPending||(!selected.length&&!retryFrom)||!consent.checked||(!emailWrap.hidden&&(!email.value.trim()||!email.checkValidity()));
      list.querySelectorAll('[data-origin-remove]').forEach(b=>{b.disabled=frozen;b.onclick=()=>{selected.splice(Number(b.dataset.originRemove),1);consent.checked=false;render();};});
    };
    consent.onchange=render;email.oninput=render;render();
    async function checkCatalog(){
      if(frozen||busy||catalogPending||!anchor.isConnected)return false;
      catalogPending=true;render();
      try{
        const data=await api(base+'/catalog-revisions',{headers});
        if(frozen||busy||!anchor.isConnected||data.enabled!==true)return false;
        const next=data.revisions;
        const changed=catalogBaseline&&providers.some(p=>catalogBaseline[p]!==next[p]);catalogBaseline=next;
        if(changed){
          const hadSelection=selected.length>0;
          catalogGeneration++;selected.splice(0);consent.checked=false;
          for(const clear of clearCatalogOffers)clear();
          msg.textContent=hadSelection?'Katalog mitra berubah. Cari dan pilih ulang layanan sebelum membayar.':'Katalog mitra berubah. Cari penawaran terbaru.';
          return true;
        }
        return false;
      }catch{return false;}
      finally{catalogPending=false;render();}
    }
    // Keep a separate snapshot; do not let a failing poll replace the last revision.
    async function readInitialCatalogue(){
      try{const d=await api(base+'/catalog-revisions',{headers});if(d.enabled===true)catalogBaseline=d.revisions;}catch{}
    }
    try{
      const saved=await api(base+'/origin-checkout',{headers});
      if(saved.order){
        if(previous&&saved.status==='REVIEW_REQUIRED'&&saved.order.paymentState==='unpaid'&&saved.order.reviewToken===previous.order.reviewToken){
          retryFrom=saved.order.reviewToken;previous=saved;
          const note=document.createElement('p');note.className='form-hint';note.textContent='Total sebelumnya '+money(saved.order.totalPrice)+'. Pilih ulang dari harga terbaru, atau lanjut hanya dengan rental. '+saved.addons.map(x=>(x.name||x.provider)+': '+money(x.totalPrice)+(Number.isSafeInteger(x.observedTotalPrice)?' → '+money(x.observedTotalPrice):'')+' · '+(x.errorCode||x.state)).join(' | ');
          anchor.querySelector('#originReview').prepend(note);render();
        }else{renderOriginReceipt(anchor,saved,reconcile,refund,review,cancel);return;}
      }
    }catch(e){msg.textContent='Status checkout belum dapat dipastikan. Periksa reservasi sebelum melanjutkan.';return;}
    await readInitialCatalogue();
    if(!anchor.isConnected)return;
    for(const provider of providers){
      const hotel=provider==='hotel';const panel=document.createElement('article');panel.className='panel';panel.dataset.originProvider=provider;
      panel.innerHTML='<span class="eyebrow">'+(hotel?'JOGJASTAY':'WISATA JOGJA')+'</span><h3>'+(hotel?'Tambah kamar hotel':'Tambah tiket wisata')+'</h3><div class="form-grid"><label class="field">Wilayah<select data-origin-region><option>Kota Yogyakarta</option><option>Sleman</option><option>Bantul</option><option>Gunungkidul</option><option>Kulon Progo</option></select></label><label class="field">'+(hotel?'Check-in':'Tanggal kunjungan')+'<input type="date" data-origin-start></label>'+(hotel?'<label class="field">Check-out<input type="date" data-origin-end></label>':'<label class="field">Jumlah tiket<input type="number" min="1" max="20" value="1" data-origin-qty></label>')+'<button type="button" class="btn btn-outline" data-origin-search disabled>Cari penawaran</button><label class="field span-2">Penawaran<select data-origin-offer><option value="">Pilih penawaran</option></select></label><button type="button" class="btn" data-origin-add disabled>Tambahkan ke pesanan</button><p class="form-status span-2" data-origin-note role="status">Memeriksa kesiapan provider…</p></div>';
      anchor.querySelector('#originProviders').append(panel);const get=n=>panel.querySelector('[data-origin-'+n+']'),start=get('start'),end=get('end'),search=get('search'),offer=get('offer'),add=get('add'),note=get('note');
      start.value=result.startDate;start.min=result.startDate;start.max=result.endDate;if(end){end.value=result.endDate;end.min=result.startDate;end.max=result.endDate;}
      let rows=[],ready=false,searching=false;
      const clear=()=>{rows=[];offer.replaceChildren(new Option('Pilih penawaran',''));add.disabled=true;};
      clearCatalogOffers.push(clear);
      for(const el of [get('region'),start,end,get('qty')].filter(Boolean))el.onchange=clear;
      try{ready=(await request(provider,'capabilities')).ready===true;}catch{}
      if(!panel.isConnected)return;
      note.textContent=ready?'Cari harga dan stok terbaru.':'Provider belum mendukung pembayaran gabungan.';search.disabled=!ready;
      search.onclick=async()=>{if(frozen||searching||!ready)return;const startDate=start.value,endDate=hotel?end.value:startDate,quantity=hotel?1:Number(get('qty').value);if(!validDate(startDate)||!validDate(endDate)||startDate<result.startDate||endDate>result.endDate||(hotel&&endDate<=startDate)||!Number.isInteger(quantity)||quantity<1||quantity>20){note.textContent='Periksa periode rental dan jumlah.';return;}searching=true;search.disabled=true;clear();const generation=catalogGeneration;try{const d=await request(provider,'offers',{region:get('region').value,startDate,endDate,quantity});if(generation!==catalogGeneration||!panel.isConnected)return;rows=(d.offers||[]).filter(x=>typeof x.offerKey==='string'&&typeof x.name==='string'&&Number.isSafeInteger(x.totalPrice)&&x.totalPrice>=0&&Date.parse(x.expiresAt)>Date.now());for(const x of rows)offer.append(new Option(x.name+' — '+money(x.totalPrice),x.offerKey));note.textContent=rows.length?'Pilih penawaran.':'Tidak ada penawaran tersedia.';}catch(e){note.textContent=e.message;}finally{searching=false;search.disabled=frozen||!ready;}};
      offer.onchange=()=>{add.disabled=frozen||!offer.value;};
      add.onclick=()=>{if(frozen)return;const x=rows.find(x=>x.offerKey===offer.value);if(!x||Date.parse(x.expiresAt)<=Date.now()){note.textContent='Penawaran kedaluwarsa. Cari ulang.';return;}if(selected.some(s=>s.provider===provider&&s.offerKey===x.offerKey)){note.textContent='Penawaran sudah dipilih.';return;}if(selected.filter(s=>s.provider===provider).length>=3||selected.length>=6){note.textContent='Maksimal tiga layanan tambahan per jenis.';return;}selected.push({...x,provider});consent.checked=false;render();note.textContent='Ditambahkan. Periksa ringkasan pesanan.';};
    }
    const timer=setInterval(()=>{if(!anchor.isConnected||!anchor.querySelector('#originPay')){clearInterval(timer);return;}void checkCatalog();},15000);
    let payload=null;
    pay.onclick=async()=>{
      if(busy||pay.disabled||catalogPending)return;
      if(!payload){const changed=await checkCatalog();if(changed||pay.disabled||!anchor.isConnected)return;}
      if(!payload&&selected.some(x=>Date.parse(x.expiresAt)<=Date.now())){msg.textContent='Penawaran kedaluwarsa. Hapus dan cari ulang sebelum membayar.';return;}
      if(!payload&&retryFrom&&!confirm('Total lama '+money(previous.order.totalPrice)+'. Total baru '+money(result.totalPrice+selected.reduce((n,x)=>n+x.totalPrice,0))+'. '+(selected.length?'Lanjut dengan layanan pilihan terbaru?':'Lanjut tanpa add-on dengan pembayaran rental simulasi di awal?')+' Pembayaran hanya simulasi.'))return;
      if(!payload){payload={method:'simulated_prepaid',consent:true,...(retryFrom?{retryFrom,reviewConsent:true}:{}),...(!emailWrap.hidden?{email:email.value.trim()}:{}),addons:selected.map(x=>({provider:x.provider,offerKey:x.offerKey,expectedTotalPrice:x.totalPrice}))};}
      frozen=true;busy=true;anchor.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);msg.textContent='Memvalidasi semua hold dan memproses satu pembayaran simulasi…';
      try{const d=await api(base+'/origin-checkout',{method:'POST',headers,body:JSON.stringify(payload)});renderOriginReceipt(anchor,d,reconcile,refund,review,cancel);}
      catch(e){try{const d=await api(base+'/origin-checkout',{headers});if(d.order){renderOriginReceipt(anchor,d,reconcile,refund,review,cancel);return;}}catch{}msg.textContent=e.message+' Periksa kembali pesanan yang sama; jangan membuat reservasi baru.';busy=false;pay.disabled=false;pay.textContent='Periksa ulang checkout yang sama';}
    };
  }
  function loadDirectAddons(root,result){
    const providers=Array.isArray(result.directBookingProviders)?
      [...new Set(result.directBookingProviders.filter(x=>x==='hotel'||x==='wisata'))]:[];
    const anchor=root.querySelector('#rentalPartnerOffers');
    if(!anchor||!providers.length||!result.accessToken)return;
    const request=(provider,directAction,extra={})=>api('/api/v1/rentals/bookings/'+encodeURIComponent(result.bookingId)+'/options',{
      method:'POST',headers:{'X-Booking-Token':result.accessToken},body:JSON.stringify({provider,directAction,...extra})
    });
    for(const provider of providers)void (async()=>{
      try{const caps=await request(provider,'capabilities');if(caps.ready!==true||!anchor.isConnected)return;}catch{return;}
      const hotel=provider==='hotel';
      const panel=document.createElement('article');panel.className='panel';panel.dataset.directProvider=provider;
      panel.style.marginTop='16px';
      panel.innerHTML='<span class="eyebrow">'+(hotel?'JOGJASTAY':'WISATA JOGJA')+'</span><h3>'+(hotel?'Pesan kamar langsung':'Pesan tiket langsung')+'</h3>'+
        '<p class="form-hint">Opsional. Harga dan pemesanan dikelola penyedia. Pembayaran terpisah dari rental.</p>'+
        '<div class="form-grid"><label class="field">Wilayah<select data-direct-region><option>Kota Yogyakarta</option><option>Sleman</option><option>Bantul</option><option>Gunungkidul</option><option>Kulon Progo</option></select></label>'+
        '<label class="field">'+(hotel?'Check-in':'Tanggal kunjungan')+'<input data-direct-start type="date" required></label>'+
        (hotel?'<label class="field">Check-out<input data-direct-end type="date" required></label>':'<label class="field">Jumlah tiket<input data-direct-qty type="number" min="1" max="20" value="1"></label>')+
        '<button type="button" data-direct-search class="btn btn-outline">Cari penawaran</button>'+
        '<label class="field span-2">Penawaran<select data-direct-offer><option value="">Pilih penawaran</option></select></label>'+
        (hotel?'':'<label class="field span-2">Email penerima tiket<input type="email" data-direct-email maxlength="120" autocomplete="email"></label>')+
        '<label class="span-2"><input type="checkbox" data-direct-consent> Saya menyetujui pengiriman nama dan '+(hotel?'nomor HP':'email')+' ke penyedia untuk pesanan ini.</label>'+
        '<div class="span-2 rental-offer-actions"><button type="button" data-direct-hold class="btn" disabled>Tahan penawaran</button><button type="button" data-direct-confirm class="btn" hidden>Konfirmasi pesanan</button><button type="button" data-direct-release class="btn btn-outline" hidden>Lepaskan hold</button><button type="button" data-direct-status class="btn btn-outline">Periksa status</button></div>'+
        '<p class="span-2 form-status" data-direct-message role="status"></p></div>';
      anchor.append(panel);
      const get=n=>panel.querySelector('[data-direct-'+n+']');
      const search=get('search'),offer=get('offer'),consent=get('consent'),hold=get('hold'),
        confirm=get('confirm'),release=get('release'),status=get('status'),message=get('message'),email=get('email');
      get('start').value=result.startDate;
      get('start').min=dayOffset(0);
      if(hotel){get('end').value=new Date(Date.parse(result.endDate+'T00:00:00Z')+86400000).toISOString().slice(0,10);get('end').min=dayOffset(0);}
      let current=null,order=null,busy=false;
      const setChoices=rows=>{
        offer.replaceChildren(new Option('Pilih penawaran',''));
        for(const item of rows){if(item&&typeof item.offerKey==='string'&&typeof item.name==='string'&&Number.isSafeInteger(item.totalPrice)){
          const opt=new Option(item.name+' — '+money(item.totalPrice),item.offerKey);offer.append(opt);
        }}
      };
      function update(){
        const state=order?.state;
        const terminal=['reserved','cancelled','expired','rejected'].includes(state);
        search.disabled=busy||Boolean(order);
        for(const el of [get('region'),get('start'),get('end'),get('qty'),offer].filter(Boolean))el.disabled=busy||Boolean(order);
        hold.hidden=Boolean(state&&state!=='creating');
        hold.disabled=busy||!consent.checked||!(order?.offer?.offerKey||offer.value)||Boolean(terminal);
        confirm.hidden=!['held','confirming'].includes(state);
        release.hidden=!['held','releasing'].includes(state);
        confirm.disabled=release.disabled=status.disabled=busy;
        consent.disabled=busy||Boolean(state&&state!=='creating');
        if(email)email.disabled=busy||Boolean(state&&state!=='creating');
      }
      function show(row){
        order=row||null;
        if(!row)return;
        if(row.offer){setChoices([row.offer]);offer.value=row.offer.offerKey;}
        const labels={creating:'Permintaan belum pasti. Ulangi hold dengan data dan penawaran yang sama.',held:'Hold aktif. Konfirmasi atau lepaskan sebelum kedaluwarsa.',confirming:'Konfirmasi belum pasti. Periksa status atau ulangi konfirmasi yang sama.',releasing:'Pelepasan belum pasti. Periksa status atau ulangi pelepasan.',reserved:'Reservasi berhasil.',cancelled:'Hold dilepas.',expired:'Hold kedaluwarsa.',rejected:'Penawaran ditolak. Pemesanan baru dapat dilanjutkan di aplikasi mitra.'};
        message.textContent=(labels[row.state]||'Periksa status pemesanan.')+
          (row.state==='reserved'&&row.voucherCode?' Bukti pemesanan: '+row.voucherCode+'. Pembayaran: '+(row.paymentState==='paid'?'tercatat lunas':'belum lunas')+'.':'');
      }
      async function run(action,extra={}){
        if(busy)return;busy=true;update();message.textContent='Memeriksa penyedia…';
        try{
          const data=await request(provider,action,extra);
          if(data.order)show(data.order);
          else if(action==='offers'){setChoices(Array.isArray(data.offers)?data.offers:[]);message.textContent=data.offers?.length?'Pilih penawaran dan setujui pengiriman data.':'Tidak ada penawaran tersedia.';}
          else if(action==='status'){message.textContent='Belum ada pesanan langsung.';}
        }catch(e){
          message.textContent=e.message;
          if(action!=='status'&&action!=='offers'){
            try{const latest=await request(provider,'status');if(latest.order)show(latest.order);}catch{}
          }
        }finally{busy=false;update();}
      }
      search.addEventListener('click',()=>{
        const startDate=get('start').value,endDate=hotel?get('end').value:startDate,quantity=hotel?1:Number(get('qty').value);
        if(!validDate(startDate)||!validDate(endDate)||(hotel&&endDate<=startDate)||!Number.isInteger(quantity)||quantity<1||quantity>20){message.textContent='Periksa tanggal dan jumlah.';return;}
        order=null;setChoices([]);void run('offers',{region:get('region').value,startDate,endDate,quantity});
      });
      offer.addEventListener('change',update);consent.addEventListener('change',update);
      hold.addEventListener('click',()=>{
        const key=order?.offer?.offerKey||offer.value;
        if(!consent.checked||!key)return;
        if(email&&(!email.value.trim()||!email.checkValidity())){message.textContent='Isi email penerima tiket yang valid.';return;}
        void run('hold',{offerKey:key,consent:true,...(email?{email:email.value.trim()}: {})});
      });
      confirm.addEventListener('click',()=>void run('confirm'));
      release.addEventListener('click',()=>void run('release'));
      status.addEventListener('click',()=>void run('status'));
      update();void run('status');
    })();
  }

  function loadPostRentalOffers(root,bookingId,accessToken,initialPayment,rentalStart,rentalEnd){
    const panel=root.querySelector('#rentalPartnerOffers');if(!panel)return;
    const region=panel.querySelector('#partnerOfferRegion');
    const hotelList=panel.querySelector('#partnerOfferHotelList');
    const wisataList=panel.querySelector('#partnerOfferWisataList');
    const summary=panel.querySelector('#partnerOfferSelected');
    const note=panel.querySelector('#partnerOfferFeedback');
    const reload=panel.querySelector('#partnerOfferReload');
    const save=panel.querySelector('#partnerOfferSave');
    const payment=panel.querySelector('#partnerOfferPaymentMethod');
    const feedback=panel.querySelector('#partnerOfferSaveFeedback');
    const hotelContinue=panel.querySelector('#partnerOfferHotelContinue');
    const wisataContinue=panel.querySelector('#partnerOfferWisataContinue');
    const deepLink=(kind,id)=>providerOfferUrl(kind,id,rentalStart,rentalEnd,region.value);
    const updatePartnerLinks=()=>{
      const hotelHref=selectedHotel?deepLink('hotel',selectedHotel.id):null;
      hotelContinue.hidden=!hotelHref;
      if(hotelHref){
        hotelContinue.href=hotelHref;
        hotelContinue.textContent='Lihat kamar '+selectedHotel.name+' ↗';
        hotelContinue.setAttribute('aria-label','Lanjut ke hotel '+selectedHotel.name+' di JogjaStay');
      }else hotelContinue.removeAttribute('href');
      wisataContinue.replaceChildren();
      for(const item of selectedWisata){
        const href=deepLink('wisata',item.id);
        if(!href)continue;
        const a=document.createElement('a');
        a.href=href;
        a.target='_blank';a.rel='noopener noreferrer';
        a.textContent='Lanjut ke tiket '+item.name+' ↗';
        wisataContinue.append(a);
      }
      wisataContinue.hidden=!wisataContinue.childElementCount;
    };
    if(initialPayment)payment.value=initialPayment;
    let selectedHotel=null,selectedWisata=[],sequence=0;
    let catalogReady=false,working=false;
    const setText=(node,text)=>{node.textContent=text;};
    function drawSummary(){
      const choices=[];
      if(selectedHotel)choices.push('Hotel: '+selectedHotel.name);
      if(selectedWisata.length)choices.push('Wisata: '+selectedWisata.map(x=>x.name).join(', '));
      summary.replaceChildren();
      updatePartnerLinks();
      if(!choices.length){summary.textContent='Belum ada hotel atau wisata yang dipilih. Bagian ini boleh dilewati.';return;}
      const heading=document.createElement('strong');
      heading.textContent='Hotel dan wisata pilihanmu';
      const list=document.createElement('ul');
      for(const choice of choices){const li=document.createElement('li');li.textContent=choice;list.append(li);}
      summary.append(heading,list);
    }
    function drawList(target,items,kind){
      target.replaceChildren();
      if(!items.length){target.textContent='Belum ada rekomendasi pada wilayah ini.';return;}
      const list=document.createElement('ul');list.className='rental-offer-list';
      for(const entry of items.slice(0,10)){
        const li=document.createElement('li');
        const copy=document.createElement('div');
        const title=document.createElement('strong');title.textContent=String(entry.name);
        const place=document.createElement('small');
        place.textContent=kind==='hotel'?String(entry.area||entry.city||region.value):
          'Destinasi di '+String(entry.city||region.value);
        copy.append(title,place);
        const button=document.createElement('button');
        button.type='button';button.className='rental-offer-pick';
        const id=kind==='hotel'?String(entry.hotelId):Number(entry.destinationId);
        const isPicked=()=>kind==='hotel'?selectedHotel?.id===id:selectedWisata.some(x=>x.id===id);
        const updateButton=()=>{
          const picked=isPicked();button.textContent=picked?'Hapus':'Tambah';
          button.setAttribute('aria-pressed',String(picked));
          li.classList.toggle('is-picked',picked);
        };
        button.addEventListener('click',()=>{
          if(kind==='hotel'){
            selectedHotel=isPicked()?null:{id,name:String(entry.name)};
          }else if(isPicked()){
            selectedWisata=selectedWisata.filter(x=>x.id!==id);
          }else{
            if(selectedWisata.length>=3){setText(feedback,'Maksimal tiga destinasi wisata. Hapus satu sebelum menambah.');return;}
            selectedWisata.push({id,name:String(entry.name)});
          }
          feedback.textContent='Belum tersimpan. Tekan Simpan pilihan agar bisa kamu lihat lagi lewat Cek Booking.';
          drawSummary();for(const update of updates)update();
        });
        const updates=buttonUpdates[kind];
        updates.push(updateButton);
        updateButton();
        li.append(copy,button);list.append(li);
      }
      target.append(list);
    }
    let buttonUpdates={hotel:[],wisata:[]};
    async function refresh(){
      const city=region.value,mine=++sequence;
      selectedHotel=null;selectedWisata=[];buttonUpdates={hotel:[],wisata:[]};
      catalogReady=false;drawSummary();
      feedback.textContent='';save.disabled=true;
      if(!city){
        setText(hotelList,'Pilih wilayah tujuan.');setText(wisataList,'Pilih wilayah tujuan.');
        note.textContent='Pilih wilayah tujuan untuk melihat hotel dan wisata.';return;
      }
      note.textContent='Mengambil rekomendasi dari layanan mitra…';
      setText(hotelList,'Memuat hotel…');setText(wisataList,'Memuat wisata…');
      reload.disabled=true;
      const links=[
        '/api/v1/integrations/hotels?city='+encodeURIComponent(city),
        '/api/v1/integrations/wisata?region='+encodeURIComponent(city)
      ];
      const [hotelResult,wisataResult]=await Promise.allSettled(links.map(url=>api(url,{cache:'no-store'})));
      if(mine!==sequence||!panel.isConnected)return;
      if(hotelResult.status==='fulfilled'&&hotelResult.value?.city===city&&
         Array.isArray(hotelResult.value.hotels)){
        const rows=hotelResult.value.hotels.filter(x=>x&&x.city===city&&x.hotelId&&x.name);
        drawList(hotelList,rows,'hotel');
      }else setText(hotelList,'Hotel belum dapat dimuat. Kamu masih bisa menyewa kendaraan.');
      if(wisataResult.status==='fulfilled'&&wisataResult.value?.city===city&&
         Array.isArray(wisataResult.value.destinations)){
        const rows=wisataResult.value.destinations.filter(x=>x&&x.city===city&&
           Number.isSafeInteger(Number(x.destinationId))&&Number(x.destinationId)>0&&x.name);
        drawList(wisataList,rows,'wisata');
      }else setText(wisataList,'Wisata belum dapat dimuat. Kamu masih bisa menyewa kendaraan.');
      catalogReady=true;save.disabled=false;reload.disabled=false;
      note.textContent='Pilih hingga satu hotel dan tiga wisata. Simpan minat agar muncul di Cek Booking, lalu selesaikan pemesanan di aplikasi mitra.';
    }
    async function saveInterests(){
      if(working||!catalogReady)return;
      working=true;save.disabled=true;feedback.textContent='Menyimpan pilihan pada reservasi…';
      const city=region.value;
      const payload={region:city,hotelId:selectedHotel?.id||null,
        wisataIds:selectedWisata.map(x=>x.id),paymentMethod:payment.value};
      try{
        const result=await api('/api/v1/rentals/bookings/'+encodeURIComponent(bookingId)+'/options',{
          method:'POST',headers:{'X-Booking-Token':accessToken},
          body:JSON.stringify(payload)
        });
        const confirmed=result.addonInterests||{};
        feedback.textContent='Tersimpan pada reservasi. '+(confirmed.hotelName?'Hotel: '+confirmed.hotelName+'. ':'')+
          ((confirmed.wisata||[]).length?(confirmed.wisata.length+' wisata. '):'')+
          'Metode pembayaran: '+payment.options[payment.selectedIndex].text+'.';
        note.textContent='Pilihan tersimpan. Pesan hotel dan tiket langsung di aplikasi mitra.';
      }catch(e){feedback.textContent='Gagal menyimpan pilihan: '+e.message;}
      finally{working=false;save.disabled=false;}
    }
    region.addEventListener('change',()=>{void refresh()});
    reload.addEventListener('click',()=>{void refresh()});
    save.addEventListener('click',()=>{void saveInterests()});
    drawSummary();void refresh();
  }
  async function booking(){
    const id=query.get('vehicle');document.title='Reservasi Kendaraan | JogjaTrans';
    document.body.classList.add('booking-page');
    main.innerHTML=`<section class="booking-intro"><div class="container"><div class="breadcrumb"><a href="/">Beranda</a> <span aria-hidden="true">/</span> Reservasi kendaraan</div><h1>Reservasi kendaraan</h1><p>Pilih tanggal sewa dan periksa rincian biaya sebelum memesan.</p></div></section>`+`<section class="page-body"><div class="container" id="bookingRoot">${!id?`<div class="empty-state"><h3>Pilih kendaraan terlebih dahulu.</h3><p>Temukan kendaraan yang sesuai sebelum membuat reservasi.</p>${buttonLink('Pilih Mobil','/mobil')} ${buttonLink('Pilih Motor','/motor','btn btn-outline')}</div>`:'Memuat detail reservasi…'}</div></section>`;
    if(!id)return;
    try{
      const vehicle=await api('/api/v1/rentals/vehicles/'+encodeURIComponent(id));
      const root=$('#bookingRoot');root.innerHTML=`<div class="booking-layout"><div class="panel"><span class="eyebrow">DATA PEMESAN</span><h2>Lengkapi reservasi</h2><form id="bookingForm" class="form-grid"><label class="field">Mulai sewa<input name="startDate" type="date" required min="${dayOffset(0)}" value="${safe(startInit)}"></label><label class="field">Selesai sewa<input name="endDate" type="date" required min="${dayOffset(0)}" value="${safe(endInit)}"></label>${vehicle.type==='mobil'?`<label class="field span-2">Pilihan layanan<select name="withDriver"><option value="false">Lepas kunci</option><option value="true">Dengan sopir</option></select></label>`:''}<label class="field">Nama lengkap<input name="customerName" required minlength="2" maxlength="100" autocomplete="name" placeholder="Nama lengkap"></label><label class="field">Nomor HP pemesan<input name="customerPhone" type="tel" required minlength="9" maxlength="20" autocomplete="tel" placeholder="08xxxxxxxxxx"></label><label class="field span-2">Metode pembayaran rental<select name="paymentMethod" required><option value="cash_on_pickup">Tunai saat serah terima kendaraan</option><option value="transfer_on_pickup">Transfer saat serah terima (instruksi dari staf)</option><option value="qris_on_pickup">QRIS saat serah terima (QRIS resmi penyedia)</option></select></label><div class="span-2"><div class="notice">Bayar saat serah terima kendaraan. Staf akan mencatat pembayaran setelah dana diterima.</div><button type="submit" class="btn btn-block" id="submitBooking">Pesan kendaraan</button><p class="form-status" id="bookingMessage" role="status"></p></div></form></div><aside class="panel summary-panel"><span class="eyebrow">RINGKASAN RESERVASI</span><h2>${safe(vehicle.name)}</h2><div id="bookingSummary">Menghitung harga…</div></aside></div>`;
      const form=$('#bookingForm');if(vehicle.type==='mobil')form.elements.withDriver.value=query.get('withDriver')==='true'?'true':'false';
      let current=null,requestId=0,submitting=false,pending=null;
      async function price(){const seq=++requestId,from=form.elements.startDate.value,to=form.elements.endDate.value,driver=vehicle.type==='mobil'&&form.elements.withDriver.value==='true';
        current=null;$('#submitBooking').disabled=true;
        if(!validDate(from)||!validDate(to)||from<dayOffset(0)||to<from){$('#bookingSummary').textContent='Periksa rentang tanggal.';current=null;return}
        try{
          const list=await vehiclesFor(vehicle.type,'all',from,to,driver);if(seq!==requestId)return;
          current=list.find(x=>x.id===vehicle.id)||null;
          $('#bookingSummary').innerHTML=current?`<div class="summary-row"><span>Model</span><strong>${safe(vehicle.name)}</strong></div><div class="summary-row"><span>Mulai</span><strong>${safe(from)}</strong></div><div class="summary-row"><span>Selesai</span><strong>${safe(to)}</strong></div><div class="summary-row"><span>Durasi</span><strong>${safe(current.days)} hari</strong></div><div class="summary-row"><span>Layanan</span><strong>${driver?'Dengan sopir':'Lepas kunci'}</strong></div><div class="summary-row"><span>Tarif per hari</span><strong>${money(current.dailyPrice+(driver?current.driverDailyPrice:0))}</strong></div><div class="summary-total"><span>Total</span><strong>${money(current.totalPrice)}</strong></div><p class="form-hint">${current.available?`${current.unitsAvailable} unit tersedia pada tanggal ini`:'Unit tidak tersedia pada tanggal ini'}</p>`:'Pilihan belum tersedia.';
          $('#submitBooking').disabled=submitting||!current?.available;
        }catch(e){if(seq===requestId){current=null;$('#submitBooking').disabled=true;$('#bookingSummary').textContent=e.message}}
      }
      for(const fld of ['startDate','endDate','withDriver'])if(form.elements[fld])form.elements[fld].addEventListener('change',price);
      let bookingKey=crypto.randomUUID();
      const lockFields=locked=>{for(const field of form.querySelectorAll('input,select'))field.disabled=locked;};
      form.addEventListener('submit',async event=>{
        event.preventDefault();if(submitting)return;
        if(!pending&&!current?.available){notice('Periksa kembali stok kendaraan.');return}
        const btn=$('#submitBooking');submitting=true;btn.disabled=true;
        try{
          if(!pending){
            const values=Object.fromEntries(new FormData(form).entries()),previous=current;
            lockFields(true);
            $('#bookingMessage').textContent='Memeriksa harga dan ketersediaan…';
            await price();
            if(!current?.available){$('#bookingMessage').textContent='Kendaraan tidak tersedia atau pemeriksaan gagal. Pilih kembali periode sewa.';return}
            if(current.totalPrice!==previous.totalPrice){$('#bookingMessage').textContent='Harga berubah. Periksa total terbaru, lalu tekan Pesan kendaraan kembali jika setuju.';return}
            pending={vehicleId:vehicle.id,startDate:values.startDate,endDate:values.endDate,withDriver:values.withDriver==='true',customerName:values.customerName.trim(),customerPhone:values.customerPhone.trim(),paymentMethod:values.paymentMethod,expectedTotalPrice:current.totalPrice};
          }
          $('#bookingMessage').textContent='Mencatat reservasi…';
          const result=await api('/api/v1/rentals/bookings',{method:'POST',headers:{'Idempotency-Key':bookingKey},body:JSON.stringify(pending)});
          if(!result.bookingId||!result.accessToken)throw Error('Respons reservasi belum dapat dipastikan.');
          const bundlingUrl=new URL(PARTNER_APPS.itinerary);
          for(const [key,value] of Object.entries({from:'jogjatrans',vehicleId:pending.vehicleId,startDate:pending.startDate,endDate:pending.endDate,withDriver:String(pending.withDriver)}))bundlingUrl.searchParams.set(key,value);
          const wa=whatsappUrl(result);
          const waPanel=wa?`<div class="wa-confirm"><a class="btn wa-btn" id="confirmWA" href="${safe(wa)}" target="_blank" rel="noopener noreferrer">Hubungi staf lewat WhatsApp ↗</a><small>Pesan WhatsApp sudah disiapkan. Kirim untuk menanyakan konfirmasi reservasi kepada staf.</small></div>`:'';
          root.innerHTML=`<div class="success-pane"><header class="booking-success-header"><div class="booking-success-kicker"><span class="success-mark" aria-hidden="true">✓</span><span class="eyebrow">RESERVASI BERHASIL DICATAT</span></div><h1>Reservasi berhasil dicatat</h1><p>Simpan kode booking dan nomor HP pemesan untuk mengecek status. Reservasi menunggu konfirmasi staf.</p></header><div class="booking-receipt-grid"><div class="booking-reference"><span class="eyebrow">KODE RESERVASI</span><p>Simpan kode ini untuk melihat perkembangan pesanan.</p><div class="codes"><div class="code-card"><small>Kode booking</small><code id="resultBookingId">${safe(result.bookingId)}</code><button type="button" data-copy="resultBookingId">Salin kode</button></div></div></div><div class="booking-receipt-details"><span class="eyebrow">RINGKASAN RENTAL</span><h2>${safe(result.vehicleName)}</h2><div class="booking-receipt-fact"><span>Durasi sewa</span><strong>${safe(result.days)} hari</strong></div><div class="booking-receipt-fact"><span>Total biaya rental</span><strong>${money(result.totalPrice)}</strong></div><div class="booking-receipt-fact"><span>Metode pembayaran</span><strong>${safe(({'cash_on_pickup':'Tunai','transfer_on_pickup':'Transfer','qris_on_pickup':'QRIS'})[result.paymentMethod]||'Tunai')} saat serah terima</strong></div><span class="booking-payment-pending">Pembayaran belum diterima</span></div></div><div class="booking-next-step"><div><span class="eyebrow">LANGKAH BERIKUTNYA</span><h2>Tunggu konfirmasi dari staf</h2><p>Pantau status reservasi sebelum mengambil kendaraan.</p></div><div class="booking-next-actions">${waPanel}${buttonLink('Cek status reservasi','/cek-booking','btn btn-outline')}</div></div><section class="rental-partner-offers" id="rentalPartnerOffers" aria-label="Penawaran setelah rental"><div class="rental-partner-head"><span class="eyebrow">PILIHAN UNTUK PERJALANANMU</span><h2>Pilih hotel dan wisata (opsional)</h2><p>Simpan hotel atau wisata pilihanmu agar mudah dibuka kembali. Pesan kamar dan tiket di aplikasi mitra.</p></div><label class="field rental-partner-region">Wilayah tujuan<select id="partnerOfferRegion"><option value="">Pilih kabupaten atau kota</option><option>Kota Yogyakarta</option><option>Sleman</option><option>Bantul</option><option>Gunungkidul</option><option>Kulon Progo</option></select></label><div class="rental-partner-grid"><article><span class="eyebrow">JOGJASTAY</span><h3>Cari tempat menginap</h3><div id="partnerOfferHotelList" aria-live="polite">Pilih wilayah tujuan terlebih dahulu.</div><a id="partnerOfferHotelContinue" target="_blank" rel="noopener noreferrer" hidden>Lihat kamar hotel ↗</a><p class="rental-offer-note">Lanjutkan ke JogjaStay untuk memilih kamar dan memeriksa ketersediaan.</p></article><article><span class="eyebrow">WISATA JOGJA</span><h3>Temukan tempat wisata</h3><div id="partnerOfferWisataList" aria-live="polite">Pilih wilayah tujuan terlebih dahulu.</div><div id="partnerOfferWisataContinue" class="partner-offer-deep-links" hidden></div><p class="rental-offer-note">Lanjutkan ke Wisata Jogja untuk memilih tiket dan tanggal kunjungan.</p></article></div><div class="rental-offer-selected" id="partnerOfferSelected" aria-live="polite">Belum ada hotel atau wisata yang dipilih.</div><div class="rental-offer-selected"><strong>Ingin paket perjalanan terpadu?</strong><p class="rental-offer-note">Buka JogjaTrip untuk menyusun paket baru dengan konteks kendaraan dan tanggal. Periksa kembali pilihan di JogjaTrip. Reservasi ini tidak dipindahkan atau dipesan ulang otomatis.</p><a class="btn btn-outline btn-sm" data-bundling-link href="${safe(bundlingUrl.href)}" target="_blank" rel="noopener noreferrer">Paket Bundling di JogjaTrip ↗</a></div><details class="booking-payment-edit"><summary>Ubah metode pembayaran rental</summary><label class="field rental-partner-region">Metode pembayaran<select id="partnerOfferPaymentMethod"><option value="cash_on_pickup">Tunai saat serah terima</option><option value="transfer_on_pickup">Transfer saat serah terima (konfirmasi staf)</option><option value="qris_on_pickup">QRIS resmi saat serah terima</option></select></label><p class="form-hint">Perubahan cara bayar disimpan bersama pilihan hotel dan wisata. Pembayaran tetap dilakukan saat serah terima.</p></details><div class="rental-offer-actions"><button type="button" class="btn" id="partnerOfferSave" disabled>Simpan pilihan</button><button type="button" class="btn btn-outline btn-sm" id="partnerOfferReload">Perbarui daftar</button></div><p class="rental-offer-note" id="partnerOfferSaveFeedback" role="status"></p><p class="rental-offer-note" id="partnerOfferFeedback" role="status">Pilihan yang disimpan belum menjadi pesanan hotel atau tiket wisata.</p></section><div class="booking-bottom-actions">${buttonLink('Lihat kendaraan lain','/mobil','btn btn-outline')} ${buttonLink('Kembali ke beranda','/','btn btn-outline')}</div></div>`;
          $$('[data-copy]',root).forEach(b=>b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#'+b.dataset.copy).textContent);notice('Kode tersalin')}catch{notice('Pilih dan salin kode secara manual')}}));
          if(result.originCheckout===true){void loadOriginAddons(root,result);}
          else{loadPostRentalOffers(root,result.bookingId,result.accessToken,result.paymentMethod,result.startDate,result.endDate);loadDirectAddons(root,result);}
        }catch(e){
          if(e.status===409&&['PRICE_CHANGED','FULL'].includes(e.code)){
            pending=null;bookingKey=crypto.randomUUID();
            await price();
            $('#bookingMessage').textContent=e.message+' Periksa ringkasan terbaru.';
          }else if(e.status>=400&&e.status<500&&e.status!==408&&e.status!==409&&e.status!==429){
            pending=null;bookingKey=crypto.randomUUID();$('#bookingMessage').textContent=e.message;
          }else{
            $('#bookingMessage').textContent='Status pencatatan belum pasti. Tekan tombol kembali untuk memeriksa permintaan yang sama, tanpa membuat pesanan baru.';
          }
        }finally{
          submitting=false;
          if(form.isConnected){lockFields(Boolean(pending));btn.disabled=!pending&&!current?.available;btn.textContent=pending?'Periksa ulang reservasi':'Pesan kendaraan';}
        }
      });
      price();
    }catch(e){$('#bookingRoot').innerHTML=`<div class="empty-state"><h3>Belum bisa membuka reservasi</h3><p>${safe(e.message)}</p>${buttonLink('Pilih Kendaraan','/mobil')}</div>`}
  }

  function renderRecordedAddons(root,booking){
    const rows=Array.isArray(booking.addonOrders)?booking.addonOrders:[];
    if(!rows.length)return;
    const section=document.createElement('section');section.className='saved-partner-offers';
    const title=document.createElement('h3');title.textContent='Status pesanan tambahan terakhir';section.append(title);
    const hint=document.createElement('p');hint.textContent='Status terakhir yang tercatat pada JogjaTrans. Untuk perubahan setelah konfirmasi, hubungi penyedia terkait.';section.append(hint);
    const labels={creating:'Belum pasti',held:'Hold terakhir tercatat aktif',confirming:'Konfirmasi belum pasti',releasing:'Pelepasan belum pasti',reserved:'Reservasi tercatat',cancelled:'Hold dilepas',expired:'Kedaluwarsa',rejected:'Ditolak'};
    for(const row of rows){
      if(!row||!['hotel','wisata'].includes(row.provider))continue;
      const item=document.createElement('p');
      item.textContent=(row.provider==='hotel'?'JogjaStay':'Wisata Jogja')+' — '+String(row.name||'Pesanan')+' · '+(labels[row.state]||'Periksa penyedia')+
        (row.state==='reserved'&&row.voucherCode?' · Bukti pemesanan '+row.voucherCode:'')+
        (Number.isSafeInteger(row.totalPrice)?' · '+money(row.totalPrice):'')+
        (row.state==='reserved'&&row.paymentState?' · '+(row.paymentState==='paid'?'Lunas tercatat':'Belum lunas'):'');
      section.append(item);
    }
    root.append(section);
  }

  // Read-only booking lookup shows saved interests as follow-up actions, not completed purchases.
  function renderSavedPartnerOffers(root,booking){
    const interests=booking.addonInterests||{};
    const hotel=interests.hotelName?{name:String(interests.hotelName),id:interests.hotelId}:null;
    const trips=Array.isArray(interests.wisata)?interests.wisata.filter(x=>x&&x.name).slice(0,3):[];
    if(!hotel&&!trips.length)return;
    const section=document.createElement('section');section.className='saved-partner-offers';
    section.setAttribute('aria-label','Pilihan Hotel dan Wisata yang tersimpan');
    const title=document.createElement('h3');title.textContent='Lanjutkan pilihan perjalanan';
    const detail=document.createElement('p');detail.className='saved-partner-note';
    detail.textContent='Hotel dan wisata ini tersimpan sebagai pilihan. Pemesanan kamar dan tiket dikelola oleh aplikasi mitra masing-masing.';
    section.append(title,detail);
    const cards=document.createElement('div');cards.className='saved-partner-grid';
    const cancelled=booking.status==='cancelled';
    const add=(kind,id,name)=>{
      const card=document.createElement('article');card.className='saved-partner-card';
      const provider=document.createElement('small');provider.className='saved-partner-provider';
      provider.textContent=kind==='hotel'?'HOTEL · JOGJASTAY':'TIKET · WISATA JOGJA';
      const heading=document.createElement('strong');heading.textContent=name;
      const label=document.createElement('span');label.className='saved-partner-state';label.textContent='Pilihan tersimpan';
      card.append(provider,heading,label);
      const url=!cancelled&&providerOfferUrl(kind,id,booking.startDate,booking.endDate,interests.region);
      if(url){
        const link=document.createElement('a');link.className='saved-partner-link';
        link.href=url;link.target='_blank';link.rel='noopener noreferrer';
        link.textContent=kind==='hotel'?'Lihat hotel & pilih kamar ↗':'Lihat tiket di Wisata Jogja ↗';
        link.setAttribute('aria-label','Lanjutkan '+name+' di '+(kind==='hotel'?'JogjaStay':'Wisata Jogja'));
        card.append(link);
      }else{
        const hint=document.createElement('small');hint.className='saved-partner-fallback';
        hint.textContent=cancelled?'Rental dibatalkan. Periksa kembali rencana perjalanan.':'Tautan pilihan belum tersedia. Buka katalog mitra untuk memilih ulang.';
        card.append(hint);
      }
      cards.append(card);
    };
    if(hotel)add('hotel',hotel.id,hotel.name);
    for(const trip of trips)add('wisata',trip.id??trip.destinationId,String(trip.name));
    section.append(cards);root.append(section);
  }
  function lookup(){
    document.title='Cek Booking | JogjaTrans';
    main.innerHTML=pageIntro('Cek Reservasi','Cek status rental dengan kode booking dan nomor HP pemesan.')+`<section class="page-body"><div class="container"><div class="panel lookup-panel"><span class="eyebrow">STATUS RESERVASI</span><h2>Masukkan kode reservasi</h2><form id="lookupForm" class="form-grid"><label class="field span-2">Kode booking<input name="bookingId" required placeholder="RT-XXXXXXXXXX" autocomplete="off"></label><label class="field span-2" id="lookupPhoneField">Nomor HP pemesan<input name="customerPhone" type="tel" inputmode="tel" required autocomplete="tel" placeholder="08xxxxxxxxxx atau +628xxxxxxxxxx"></label><label class="field span-2" id="lookupLegacyField" hidden>Kode akses transaksi lama (TR-)<input name="accessToken" type="password" autocomplete="off" placeholder="Kode akses perjalanan terdahulu"></label><p class="form-hint span-2">Gunakan nomor HP yang kamu masukkan saat memesan kendaraan.</p><div class="span-2"><button class="btn btn-block" type="submit">Cek reservasi</button><p id="lookupMessage" class="form-status" role="status"></p></div></form><div class="lookup-result" id="lookupResult"></div></div></div></section>`;
    const updateLookupFields=()=>{
      const oldTrip=$('#lookupForm [name=bookingId]').value.trim().toUpperCase().startsWith('TR-');
      $('#lookupPhoneField').hidden=oldTrip;
      $('#lookupLegacyField').hidden=!oldTrip;
      $('#lookupPhoneField input').required=!oldTrip;
      $('#lookupLegacyField input').required=oldTrip;
      $('#lookupForm .form-hint').textContent=oldTrip?'Gunakan kode akses yang diterima saat memesan perjalanan.':'Gunakan nomor HP yang kamu masukkan saat memesan kendaraan.';
    };
    $('#lookupForm [name=bookingId]').addEventListener('input',updateLookupFields);
    updateLookupFields();
    $('#lookupForm').addEventListener('submit',async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget).entries());const code=String(data.bookingId||'').toUpperCase().trim(),legacy=code.startsWith('TR-');
      const proof=legacy?String(data.accessToken||'').trim():String(data.customerPhone||'').trim();
      if(!/^((RT)|(TR))-[A-Z0-9]{10}$/.test(code) || (legacy?proof.length<10:proof.replace(/\D/g,'').length<9)){
        $('#lookupMessage').textContent='Periksa kode booking dan '+(legacy?'kode akses transaksi lama.':'nomor HP pemesan.');return;
      }
      $('#lookupMessage').textContent='Memeriksa reservasi…';$('#lookupResult').replaceChildren();
      try{const result=code.startsWith('RT-')?
        await api('/api/v1/rentals/lookup',{method:'POST',body:JSON.stringify({bookingId:code,customerPhone:proof})}):
        await api('/api/v1/transport/bookings/'+encodeURIComponent(code),{headers:{'X-Booking-Token':proof}});$('#lookupMessage').textContent='Reservasi ditemukan.';const rows=[['Kode',result.bookingId],['Kendaraan',result.vehicleName||result.optionId],['Periode',result.startDate?result.startDate+' – '+result.endDate:result.travelDate],['Total',money(result.totalPrice)],['Status',STATUS_LABEL[result.status]||result.status]];if(code.startsWith('RT-')){const methods={cash_on_pickup:'Tunai saat serah terima',transfer_on_pickup:'Transfer saat serah terima',qris_on_pickup:'QRIS saat serah terima'};const partnerPayment=result.paymentChannel==='partner_simulated';const originPayment=result.paymentChannel==='origin_simulated';const state=result.paymentState==='paid'?(originPayment?'Lunas (simulasi JogjaTrans)':partnerPayment?'Lunas (simulasi mitra)':'Lunas (diverifikasi staf)'):'Belum lunas';rows.push(['Metode bayar',originPayment?'Pembayaran simulasi melalui JogjaTrans':partnerPayment?'Pembayaran simulasi melalui mitra':methods[result.paymentMethod]||'Belum ditentukan'],['Pembayaran',state]);}$('#lookupResult').innerHTML=`<span class="status-tag">${safe(STATUS_LABEL[result.status]||result.status)}</span>${rows.map(([label,value])=>`<div class="summary-row"><span>${safe(label)}</span><strong>${safe(value)}</strong></div>`).join('')}`;
        if(code.startsWith('RT-')){if(result.originBasket?.order){const pane=document.createElement('section');pane.className='panel';$('#lookupResult').append(pane);renderOriginReceipt(pane,result.originBasket);}else{renderSavedPartnerOffers($('#lookupResult'),result);renderRecordedAddons($('#lookupResult'),result);}}
      }catch(e){$('#lookupMessage').textContent=e.status===404?'Kode booking atau data pemesan tidak cocok.':e.message}
    });
  }

  // PARTNER_OFFERS_V10 — optional provider offers, not an itinerary builder.
  // The team Itinerary app handles full bundling. JogjaTrans owns rental bookings only.
  async function services(){
    document.title='Pilihan Hotel & Wisata | JogjaTrans';
    const regions=['Kota Yogyakarta','Sleman','Bantul','Gunungkidul','Kulon Progo'];
    const opts='<option value="">Pilih wilayah tujuan</option>'+
      regions.map(city=>'<option value="'+safe(city)+'">'+safe(city)+'</option>').join('');
    main.innerHTML='<section class="interop-hero"><div class="container interop-hero-inner">'+
      '<div class="interop-hero-copy"><span class="eyebrow">MITRA JOGJATRANS</span>'+
      '<h1>Temukan hotel dan tempat wisata<br><em>untuk perjalananmu.</em></h1>'+
      '<p>Butuh penginapan atau tempat wisata setelah memilih rental? Lihat rekomendasi dari JogjaStay dan Wisata Jogja. Kamu bebas melanjutkan di aplikasi mitra masing-masing.</p></div>'+
      '</div></section>'+
      '<section class="page-body interop-body"><div class="container partner-offers-page">'+
      '<div class="interop-toolbar"><div class="interop-toolbar-heading"><span class="eyebrow">LOKASI REKOMENDASI</span><strong>Pilih wilayah tujuan</strong>'+
      '<p>Temukan hotel dan destinasi wisata berdasarkan wilayah tujuanmu.</p></div>'+
      '<label class="field">Wilayah<select id="interopRegion">'+opts+'</select></label>'+
      '<button type="button" class="btn interop-submit" id="interopReload">Tampilkan rekomendasi ↗</button></div>'+
      '<p id="interopOfferFeedback" class="rental-offer-note" role="status">Pilih wilayah untuk melihat hotel dan wisata yang tersedia.</p>'+
      '<div class="rental-partner-grid partner-offers-grid">'+
      '<article><span class="eyebrow">HOTEL JOGJASTAY</span><h2>Penginapan di wilayah ini</h2>'+
      '<div id="interopSourceHotel" class="interop-offer-status"><small>Belum memilih wilayah</small></div>'+
      '<div id="interopHotelResults" aria-live="polite">Pilih wilayah terlebih dahulu.</div>'+
      '<a href="'+PARTNER_APPS.hotel+'" target="_blank" rel="noopener noreferrer">Lanjut ke JogjaStay ↗</a></article>'+
      '<article><span class="eyebrow">WISATA JOGJA</span><h2>Tempat yang bisa dikunjungi</h2>'+
      '<div id="interopSourceWisata" class="interop-offer-status"><small>Belum memilih wilayah</small></div>'+
      '<div id="interopWisataResults" aria-live="polite">Pilih wilayah terlebih dahulu.</div>'+
      '<a href="'+PARTNER_APPS.wisata+'" target="_blank" rel="noopener noreferrer">Lanjut ke Wisata Jogja ↗</a></article>'+
      '</div>'+
      '<div class="interop-disclaimer"><strong>Penawaran opsional</strong><p>Hotel dan wisata memiliki pemesanan serta pembayaran masing-masing. Pilih layanan di aplikasi mitra untuk melihat harga, ketersediaan, dan menyelesaikan pesanan.</p></div>'+
      '<div class="hero-actions"><a class="btn" href="/mobil">Lihat Rental Mobil ↗</a> <a class="btn btn-outline" href="/motor">Lihat Rental Motor ↗</a></div>'+
      '</div></section>';
    const select=$('#interopRegion');
    const hotelList=$('#interopHotelResults'),wisataList=$('#interopWisataResults');
    const hotelStatus=$('#interopSourceHotel small'),wisataStatus=$('#interopSourceWisata small');
    const feedback=$('#interopOfferFeedback'),reload=$('#interopReload');
    let sequence=0;
    const showText=(node,text)=>{node.textContent=text};
    const showOffers=(target,items,kind)=>{
      if(!items.length){showText(target,'Belum ada data yang tersedia untuk wilayah ini.');return;}
      const list=document.createElement('ul');list.className='rental-offer-list';
      for(const item of items){
        const li=document.createElement('li'),title=document.createElement('strong');
        title.textContent=String(item.name);
        const sub=document.createElement('small');
        sub.textContent=kind==='hotel'?String(item.area||item.city||''):String(item.city||'');
        li.append(title,sub);list.append(li);
      }
      target.replaceChildren(list);
    };
    // HOTEL_UI_RECOVERY_BEGIN — validated, bounded retry; never invent catalog rows.
    async function loadHotelWithRecovery(url,expectedRegion){
      let lastError=null;
      for(let attempt=0;attempt<3;attempt++){
        try{
          // Query-string retry and no-store prevent stale, transient empty responses.
          const target=attempt?url+'&jt_refresh='+Date.now()+'-'+attempt:url;
          const result=await api(target,{cache:'no-store'});
          if(!Array.isArray(result?.hotels)||typeof result.city!=='string'){
            throw new Error('Informasi hotel belum dapat ditampilkan. Coba lagi.');
          }
          if(result.city!==expectedRegion){
            throw new Error('Informasi hotel untuk '+expectedRegion+' belum sesuai. Coba lagi.');
          }
          if(result.total!==undefined&&Number(result.total)!==result.hotels.length){
            throw new Error('Daftar hotel belum dapat ditampilkan. Coba lagi.');
          }
          if(result.hotels.some(h=>!h||typeof h.hotelId!=='string'||!h.hotelId||
            typeof h.name!=='string'||!h.name||h.city!==expectedRegion)){
            throw new Error('Sebagian informasi hotel belum sesuai. Coba lagi.');
          }
          if(result.hotels.length)return result;
          lastError=new Error('Belum ada daftar hotel untuk '+expectedRegion+
            '. Silakan muat ulang pilihan.');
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
      const city=select.value,mine=++sequence;
      if(!regions.includes(city)){
        showText(hotelList,'Pilih wilayah tujuan.');showText(wisataList,'Pilih wilayah tujuan.');
        hotelStatus.textContent=wisataStatus.textContent='Belum memilih wilayah';
        feedback.textContent='Pilih kabupaten/kota untuk melihat penawaran.';return;
      }
      feedback.textContent='Mencari rekomendasi hotel dan wisata…';
      showText(hotelList,'Memuat hotel…');showText(wisataList,'Memuat wisata…');
      hotelStatus.textContent=wisataStatus.textContent='Memuat…';
      reload.disabled=true;
      const [hotels,wisata]=await Promise.allSettled([
        loadHotelWithRecovery('/api/v1/integrations/hotels?city='+encodeURIComponent(city),city),
        api('/api/v1/integrations/wisata?region='+encodeURIComponent(city),{cache:'no-store'})
      ]);
      if(mine!==sequence)return;
      if(hotels.status==='fulfilled'){
        const rows=hotels.value.hotels.filter(x=>x&&x.city===city&&x.name);
        hotelStatus.textContent=rows.length+' hotel';
        showOffers(hotelList,rows,'hotel');
      }else{
        hotelStatus.textContent='Tidak terhubung';
        showText(hotelList,'Rekomendasi hotel belum tersedia. Coba muat ulang.');
      }
      if(wisata.status==='fulfilled'&&wisata.value?.city===city&&Array.isArray(wisata.value.destinations)){
        const rows=wisata.value.destinations.filter(x=>x&&x.city===city&&x.name);
        wisataStatus.textContent=rows.length+' destinasi';
        showOffers(wisataList,rows,'wisata');
      }else{
        wisataStatus.textContent='Tidak terhubung';
        showText(wisataList,'Rekomendasi wisata belum tersedia. Coba muat ulang.');
      }
      feedback.textContent='Untuk memesan kamar atau tiket, lanjutkan di aplikasi penyedia masing-masing.';
      reload.disabled=false;
    }
    select.addEventListener('change',()=>{void refresh()});
    reload.addEventListener('click',()=>{void refresh()});
    // Location is not inferred from a rental vehicle or a customer's private booking data.
  }

  function login(){
    document.title='Masuk Staf | JogjaTrans';
    main.innerHTML=`<section class="page-body"><div class="container"><div class="login-layout"><div class="login-art"><span class="eyebrow light">AREA PENGELOLA</span><h2>Kelola reservasi kendaraan dengan lebih mudah.</h2><p>Khusus staf JogjaTrans untuk mengelola pesanan dan stok kendaraan.</p></div><div class="login-form"><span class="eyebrow">AKUN STAF</span><h1>Masuk ke akun staf</h1><p class="form-hint">Masukkan nama pengguna dan kata sandi staf.</p><form id="loginForm"><label class="field">Nama pengguna<input required name="username" autocomplete="username" placeholder="Nama pengguna"></label><label class="field">Kata sandi<input required type="password" name="password" minlength="12" autocomplete="current-password" placeholder="Kata sandi staf"></label><button class="btn btn-block" type="submit">Masuk Dashboard ↗</button><p id="loginMessage" role="status" class="form-status"></p></form><p class="form-hint" style="margin-top:20px">Belum punya akun? Hubungi pengelola JogjaTrans.</p></div></div></div></section>`;
    $('#loginForm').addEventListener('submit',async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget).entries()),btn=$('#loginForm button');btn.disabled=true;$('#loginMessage').textContent='Memeriksa akun…';try{await api('/api/v1/staff/login',{method:'POST',body:JSON.stringify(f)});location.href='/staff'}catch(err){btn.disabled=false;$('#loginMessage').textContent=err.message}});
  }
  async function dashboard(){
    document.title='Dashboard Staf | JogjaTrans';
    const staffNav=$('#mainNav a[data-nav="login"]');if(staffNav){staffNav.href='/staff';staffNav.textContent='Dashboard Staf'}
    main.innerHTML=pageIntro('Dashboard Staf','Kelola reservasi, verifikasi pembayaran, dan perbarui stok kendaraan.','AREA PENGELOLA')+'<section class="page-body"><div class="container" id="dashboardRoot">Memeriksa akses staf…</div></section>';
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
          <button type="button" class="btn btn-sm" data-save="${safe(b.bookingId)}"${disabled}>Simpan perubahan</button></div>
        </div>`;
      };
      const stat=(label,value)=>`<div class="stat-card"><small>${safe(label)}</small><strong>${value}</strong></div>`;
      root.innerHTML=`<div class="staff-header"><div><span class="eyebrow">AKUN STAF</span><h2>Halo, ${safe(data.username)}</h2></div><div class="staff-header-actions"><button class="btn btn-outline btn-sm" id="logoutButton">Keluar</button></div></div>
        <div class="dashboard-stats">${stat('Reservasi rental',safe(data.rentalBookings))}${stat('Booking aktif',safe(data.activeBookings))}${stat('Nilai booking aktif',money(data.activeBookingValue))}${stat('Nilai booking dikonfirmasi',money(data.confirmedBookingValue))}${stat('Model kendaraan',safe(data.vehicleModels))}</div>
        <p class="staff-finance-note">Nilai booking adalah total tagihan, bukan uang masuk. Label <strong>Lunas</strong> hanya dicatat setelah staf memverifikasi dana diterima.</p>
        <div class="staff-workspace-tabs" role="tablist" aria-label="Menu kerja admin">
          <button type="button" role="tab" aria-controls="staffReservations" aria-selected="true" class="staff-tab is-active" id="staffTabBookings" data-staff-tab="bookings">Reservasi <span>${safe(data.rentalBookings)}</span></button>
          <button type="button" role="tab" aria-controls="staffInventory" aria-selected="false" class="staff-tab" id="staffTabInventory" data-staff-tab="inventory">Inventaris <span>${safe(data.vehicleModels)}</span></button>
        </div>
        <section class="panel staff-reservations-panel" id="staffReservations" role="tabpanel" aria-labelledby="staffTabBookings">
          <div class="staff-bookings-head">
            <div><span class="eyebrow">RESERVASI RENTAL</span><h2>Verifikasi reservasi</h2><p class="form-hint">Periksa detail reservasi, hubungi pelanggan bila perlu, lalu perbarui status. Setiap perubahan langsung terlihat saat pelanggan mengecek booking.</p></div>
            <div class="staff-reservation-filters"><label class="field staff-booking-search">Cari reservasi<input id="staffBookingSearch" type="search" placeholder="Kode booking, nama, atau kendaraan" autocomplete="off"></label><label class="field staff-booking-filter">Filter status<select id="staffBookingFilter"><option value="all">Semua status</option><option value="recorded">Menunggu verifikasi</option><option value="contacted">Sedang dikonfirmasi</option><option value="confirmed">Dikonfirmasi</option><option value="cancelled">Dibatalkan</option></select></label></div>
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
            <div class="staff-payment-detail"><strong>Status pembayaran: ${b.paymentState==='paid'?(b.paymentChannel==='origin_simulated'?'Lunas · simulasi JogjaTrans':b.paymentChannel==='partner_simulated'?'Lunas · simulasi mitra':'Lunas · sudah diverifikasi staf'):'Belum lunas'}</strong><small>${b.paymentChannel==='partner_simulated'?'Pembayaran simulasi melalui mitra':b.paymentChannel==='origin_simulated'?'Pembayaran simulasi di awal melalui JogjaTrans':safe(({'cash_on_pickup':'Tunai','transfer_on_pickup':'Transfer','qris_on_pickup':'QRIS'})[b.paymentMethod]||'Belum dipilih')+' saat serah terima'}</small>${b.addonHotelName?'<small>Hotel pilihan: '+safe(b.addonHotelName)+'</small>':''}${Array.isArray(b.addonWisata)&&b.addonWisata.length?'<small>Wisata pilihan: '+safe(b.addonWisata.map(x=>x.name).join(', '))+'</small>':''}${b.status==='confirmed'&&b.paymentMethod&&b.paymentState!=='paid'?'<div class="staff-payment-action"><button type="button" class="btn btn-sm staff-payment-open" data-mark-paid="'+safe(b.bookingId)+'">Verifikasi pembayaran</button><div class="staff-payment-review" id="payment-review-'+safe(b.bookingId)+'" hidden><div class="staff-payment-review-title"><strong>Konfirmasi penerimaan pembayaran</strong><small>Pastikan dana sudah diterima sebelum mengubah status menjadi lunas.</small></div><dl class="staff-payment-review-facts"><div><dt>Kode booking</dt><dd>'+safe(b.bookingId)+'</dd></div><div><dt>Nominal</dt><dd>'+money(b.totalPrice)+'</dd></div><div><dt>Metode</dt><dd>'+safe(({'cash_on_pickup':'Tunai','transfer_on_pickup':'Transfer','qris_on_pickup':'QRIS'})[b.paymentMethod])+'</dd></div></dl><label class="staff-payment-check"><input type="checkbox" data-payment-checked="'+safe(b.bookingId)+'"><span>Saya sudah memastikan pembayaran rental ini diterima.</span></label><div class="staff-payment-review-actions"><button type="button" class="btn btn-sm" data-payment-confirm="'+safe(b.bookingId)+'" disabled>Konfirmasi lunas</button><button type="button" class="btn btn-outline btn-sm" data-payment-cancel="'+safe(b.bookingId)+'">Batal</button></div></div></div>':b.paymentState==='paid'?(b.paymentChannel==='partner_simulated'?'<span class="staff-payment-verified">Pembayaran simulasi mitra tercatat; tidak perlu verifikasi ulang.</span>':'<span class="staff-payment-verified">Pembayaran telah diverifikasi dan tercatat.</span>'):b.status!=='cancelled'?'<span class="staff-payment-awaiting">Konfirmasi reservasi terlebih dahulu sebelum memverifikasi pembayaran.</span>':''}</div>
            ${controls(b)}
          </article>`).join('')||'<div class="staff-booking-empty">Belum ada reservasi rental.</div>'}
          </div>
          <p class="staff-booking-limit">Menampilkan maksimal 20 reservasi terbaru. Riwayat lebih lama belum tersedia di dashboard ini.</p>
        </section>
        <section class="panel staff-inventory-panel" id="staffInventory" role="tabpanel" aria-labelledby="staffTabInventory" hidden><div class="staff-inventory-head"><div><span class="eyebrow">INVENTARIS</span><h2>Stok & harga kendaraan</h2><p class="form-hint">Stok tersedia dihitung berdasarkan tanggal yang dipilih. Perubahan stok berlaku untuk seluruh tanggal berikutnya.</p></div></div>
        <div class="staff-inventory-filters"><label class="field">Mulai<input id="inventoryStart" type="date" min="${safe(dayOffset(0))}" value="${safe(startInit)}"></label><label class="field">Selesai<input id="inventoryEnd" type="date" min="${safe(dayOffset(0))}" value="${safe(endInit)}"></label><label class="field">Jenis<select id="inventoryType"><option value="all">Semua kendaraan</option><option value="mobil">Mobil</option><option value="motor">Motor</option></select></label><label class="field">Cari kendaraan<input id="inventorySearch" placeholder="Nama / kode model" autocomplete="off"></label><button class="btn" type="button" id="inventoryLoad">Tampilkan stok</button></div>
        <p id="inventoryInfo" role="status" class="form-status">Memuat inventaris…</p><div id="inventoryTotals" class="staff-inventory-totals"></div><div class="table-wrap"><table class="data-table staff-inventory-table"><thead><tr><th>MODEL</th><th>HARGA / HARI</th><th>STOK</th><th>TERBOOKING</th><th>SISA</th><th>UBAH STOK</th></tr></thead><tbody id="inventoryRows"></tbody></table></div></section>`;
      // Require explicit review and acknowledgement before the real payment verification request.
      $$('#dashboardRoot [data-mark-paid]').forEach(open=>{
        const id=open.dataset.markPaid;
        const panel=document.getElementById('payment-review-'+id);
        if(!panel)return;
        const check=panel.querySelector('[data-payment-checked]');
        const confirmButton=panel.querySelector('[data-payment-confirm]');
        const cancelButton=panel.querySelector('[data-payment-cancel]');
        const reset=()=>{
          check.checked=false;confirmButton.disabled=true;panel.hidden=true;
          open.setAttribute('aria-expanded','false');open.focus();
        };
        open.setAttribute('aria-controls',panel.id);open.setAttribute('aria-expanded','false');
        open.addEventListener('click',()=>{
          const next=panel.hidden;
          $$('#dashboardRoot .staff-payment-review').forEach(x=>{x.hidden=true;});
          $$('#dashboardRoot [data-mark-paid]').forEach(x=>x.setAttribute('aria-expanded','false'));
          panel.hidden=!next;open.setAttribute('aria-expanded',String(next));
          if(next){check.checked=false;confirmButton.disabled=true;check.focus();}
        });
        check.addEventListener('change',()=>{confirmButton.disabled=!check.checked;});
        cancelButton.addEventListener('click',reset);
        confirmButton.addEventListener('click',async()=>{
          if(!check.checked||confirmButton.disabled)return;
          confirmButton.disabled=true;cancelButton.disabled=true;open.disabled=true;
          $('#staffUpdateMessage').textContent='Menyimpan verifikasi pembayaran…';
          try{
            await api('/api/v1/staff/bookings/'+encodeURIComponent(id)+'/payment',{method:'POST',body:JSON.stringify({status:'paid'})});
            notice('Pembayaran berhasil diverifikasi.');await dashboard();
          }catch(e){
            $('#staffUpdateMessage').textContent=e.message;
            cancelButton.disabled=false;open.disabled=false;confirmButton.disabled=!check.checked;
          }
        });
      });
      $$('#dashboardRoot [data-save]').forEach(btn=>btn.addEventListener('click',async()=>{
        const id=btn.dataset.save;
        const chosen=$$('#dashboardRoot [data-status]').find(s=>s.dataset.status===id)?.value;
        const feedback=$('#staffUpdateMessage');
        if(!chosen||chosen===recent.find(b=>b.bookingId===id)?.status){feedback.textContent='Pilih status baru sebelum menyimpan perubahan.';return}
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
        const term=$('#staffBookingSearch').value.toLocaleLowerCase('id').trim();
        let visible=0;
        $$('#staffBookingsList [data-booking-status]').forEach(card=>{
          const match=(filter==='all'||card.dataset.bookingStatus===filter)&&(!term||card.textContent.toLocaleLowerCase('id').includes(term));
          card.hidden=!match;
          if(match)visible++;
        });
        $('#staffBookingsVisible').textContent=visible+' reservasi ditampilkan';
      };
      $('#staffBookingFilter').addEventListener('change',filterBookings);
      $('#staffBookingSearch').addEventListener('input',filterBookings);
      filterBookings();
      activateStaffTab('bookings');
    }catch(e){$('#dashboardRoot').innerHTML=`<div class="empty-state"><h3>${e.status===401?'Akses staf diperlukan.':'Dashboard gagal dimuat.'}</h3><p>${safe(e.message)}</p>${buttonLink('Masuk Staf','/login')}</div>`}
  }

  const routes={'/':home,'/mobil':()=>catalog('mobil'),'/motor':()=>catalog('motor'),'/kendaraan':details,'/reservasi':booking,'/cek-booking':lookup,'/layanan':services,'/login':login,'/staff':dashboard};
  (routes[routePath]||(()=>{main.innerHTML=pageIntro('Halaman tidak ditemukan','Alamat yang kamu cari tidak tersedia.')+`<section class="page-body"><div class="container">${buttonLink('Kembali ke Beranda','/')}</div></section>`}))();
})();
