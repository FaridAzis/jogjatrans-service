"use strict";
(() => {
  const $ = (selector) => document.querySelector(selector);
  const money = (value) => `Rp${Number(value).toLocaleString('id-ID')}`;
  const state = { vehicles: [], selected: null, key: null, sequence: 0 };
  const categories = [
    {value:'all', label:'Semua kategori', type:'all'},
    {value:'matic', label:'Motor matic', type:'motor'},
    {value:'maxi', label:'Motor maxi', type:'motor'},
    {value:'city-car', label:'City car', type:'mobil'},
    {value:'mpv', label:'MPV', type:'mobil'},
    {value:'van', label:'Van', type:'mobil'}
  ];
  const iconMotor = '<svg viewBox="0 0 180 90" role="img" aria-label="Ilustrasi motor"><circle cx="41" cy="67" r="16"/><circle cx="137" cy="67" r="16"/><path d="M41 67l33-29 23 0 13 29h27M74 38l-8-12h-17M97 38l22-15 17 0M74 38l-15 29h51M118 23l7-8M126 15h13"/></svg>';
  const iconCar = '<svg viewBox="0 0 180 90" role="img" aria-label="Ilustrasi mobil"><path d="M22 62V47q0-8 8-9l23-5 17-18h47l19 18 16 5q8 2 8 10v14H22Z"/><path d="M53 33h82M71 16l-8 17M118 16l11 17"/><circle cx="52" cy="63" r="13"/><circle cx="132" cy="63" r="13"/></svg>';
  const localDate = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const setHidden = (selector, hidden) => {$(selector).hidden = hidden;};
  const create = (tag, className, content) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (content !== undefined) el.textContent = content;
    return el;
  };
  const request = async (url, options = {}) => {
    const res = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }});
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || `Gagal memproses permintaan (${res.status})`);
    return body;
  };
  function syncFilters() {
    const kind = $('#rentalType').value;
    const category = $('#rentalCategory');
    const old = category.value;
    category.replaceChildren(...categories.filter(item => item.type === 'all' || kind === 'all' || item.type === kind).map(item => {
      const opt = document.createElement('option'); opt.value = item.value; opt.textContent = item.label; return opt;
    }));
    category.value = [...category.options].some(option => option.value === old) ? old : 'all';
    const driver = $('#rentalDriver');
    if (kind === 'motor') { driver.checked = false; driver.disabled = true; }
    else { driver.disabled = false; }
  }
  function makeCard(vehicle) {
    const article = create('article', 'rental-vehicle');
    const art = create('div', 'rental-art');
    art.innerHTML = vehicle.type === 'motor' ? iconMotor : iconCar;
    const tag = create('span','rental-tag',vehicle.category.replace('-', ' '));
    art.append(tag);
    const main = create('div', 'rental-card-main');
    const title = create('h4','',vehicle.name);
    const desc = create('p','',vehicle.description);
    const specs = create('div','rental-specs');
    [vehicle.type === 'motor' ? 'Motor' : 'Mobil', `${vehicle.seats} kursi`, vehicle.transmission, vehicle.withDriver ? 'Dengan sopir' : 'Lepas kunci'].forEach(v => specs.append(create('span','',v)));
    const pricing = create('div','rental-pricing');
    const daily = create('div');daily.append(create('strong','',money(vehicle.dailyPrice)),create('small','',' / hari'));
    const total = create('p','',`Total ${vehicle.days} hari: ${money(vehicle.totalPrice)}${vehicle.withDriver ? ' termasuk sopir' : ''}`);
    pricing.append(daily,total);
    const availability = create('div',`rental-availability${vehicle.available ? '' : ' unavailable'}`,
      vehicle.available ? `${vehicle.unitsAvailable} unit tersedia` : 'Belum tersedia pada tanggal ini');
    const button = create('button','',vehicle.available ? 'Pilih kendaraan' : 'Tidak tersedia');
    button.type = 'button';button.disabled = !vehicle.available;
    button.addEventListener('click', () => {
      state.selected = vehicle; state.key = crypto.randomUUID();
      $('#rentalSelection').textContent = `${vehicle.name} · ${vehicle.startDate} s.d. ${vehicle.endDate} · ${vehicle.days} hari · ${vehicle.withDriver ? 'Dengan sopir' : 'Lepas kunci'} · ${money(vehicle.totalPrice)}`;
      $('#rentalBookingStatus').textContent = '';
      setHidden('#rentalBooking',false);setHidden('#rentalSuccess',true);
      $('#rentalBooking').scrollIntoView({behavior:'smooth',block:'start'});
    });
    main.append(title,desc,specs,pricing,availability,button);
    article.append(art,main);
    return article;
  }
  async function loadRental() {
    const startDate = $('#rentalStart').value;
    const endDate = $('#rentalEnd').value;
    if (!startDate || !endDate || endDate < startDate) { $('#rentalStatus').textContent='Rentang tanggal sewa tidak valid.'; return; }
    const seq = ++state.sequence;
    setHidden('#rentalBooking',true);setHidden('#rentalSuccess',true);
    state.selected = null;state.key = null;
    $('#rentalStatus').textContent = 'Memeriksa ketersediaan kendaraan…';
    $('#rentalResults').replaceChildren();
    $('#rentalCount').hidden = true;
    const params = new URLSearchParams({
      type: $('#rentalType').value, category: $('#rentalCategory').value,
      startDate, endDate, withDriver: String($('#rentalDriver').checked)
    });
    try {
      const data = await request('/api/v1/rentals/vehicles?' + params);
      if (seq !== state.sequence) return;
      state.vehicles = data.vehicles || [];
      $('#rentalResults').replaceChildren(...state.vehicles.map(makeCard));
      $('#rentalStatus').textContent = state.vehicles.length
        ? `${data.days} hari sewa · ${state.vehicles.filter(v => v.available).length} pilihan tersedia`
        : 'Tidak ada kendaraan untuk filter tersebut. Coba kategori lain.';
      $('#rentalCount').textContent = `${state.vehicles.length} kendaraan`;
      $('#rentalCount').hidden = false;
    } catch (err) {if (seq === state.sequence) $('#rentalStatus').textContent=err.message;}
  }
  $('#rentalType').addEventListener('change',syncFilters);
  $('#rentalSearch').addEventListener('submit',(event) => {event.preventDefault();loadRental();});
  $('#rentalBookingForm').addEventListener('submit',async (event) => {
    event.preventDefault();
    const vehicle = state.selected;
    if (!vehicle || !state.key) return;
    const name = $('#rentalCustomerName').value.trim();
    const phone = $('#rentalCustomerPhone').value.trim();
    if (name.length < 2 || !/^[+0-9 -]{9,20}$/.test(phone)) {
      $('#rentalBookingStatus').textContent='Periksa nama dan nomor kontak.';return;
    }
    const button = event.currentTarget.querySelector('button[type=submit]');
    button.disabled = true;
    $('#rentalBookingStatus').textContent='Mencatat reservasi…';
    try {
      const result = await request('/api/v1/rentals/bookings', {
        method:'POST',headers:{'Idempotency-Key':state.key},
        body:JSON.stringify({vehicleId:vehicle.id,startDate:vehicle.startDate,endDate:vehicle.endDate,
          withDriver:vehicle.withDriver,customerName:name,customerPhone:phone})
      });
      const section = $('#rentalSuccess');section.replaceChildren();
      section.append(create('h2','', 'Reservasi berhasil dicatat'));
      const details = create('div','rental-confirmation');
      details.append(create('p','',`Kendaraan: ${result.vehicleName}`),
        create('p','',`Periode: ${result.startDate} – ${result.endDate} (${result.days} hari)`),
        create('p','',`Pilihan: ${result.withDriver ? 'Dengan sopir' : 'Lepas kunci'}`),
        create('p','',`Total: ${money(result.totalPrice)}`));
      const booking = create('p','', 'Kode reservasi: ');booking.append(create('code','',result.bookingId));
      const token = create('p','', 'Kode akses: ');token.append(create('code','',result.accessToken));
      details.append(booking,token);
      section.append(details,create('p','', 'Simpan kedua kode untuk pengecekan reservasi. Pembayaran tidak dilakukan melalui halaman ini.'));
      setHidden('#rentalSuccess',false);
      $('#rentalBookingStatus').textContent='Reservasi tercatat.';
      section.scrollIntoView({behavior:'smooth',block:'start'});
    } catch (err) {$('#rentalBookingStatus').textContent=err.message;}
    finally {button.disabled = false;}
  });
  $('#rentalLookupForm').addEventListener('submit',async (event) => {
    event.preventDefault();
    const id = $('#rentalLookupId').value.trim().toUpperCase();
    const token = $('#rentalLookupToken').value.trim();
    const output = $('#rentalLookupResult');
    if (!/^RT-[A-Z0-9]{10}$/.test(id) || token.length < 10) {output.textContent='Periksa kode reservasi dan kode akses.';return;}
    output.textContent='Memeriksa reservasi…';
    try {
      const data = await request('/api/v1/rentals/bookings/' + encodeURIComponent(id),{headers:{'X-Booking-Token':token}});
      output.textContent=`${data.bookingId} · ${data.vehicleName} · ${data.startDate} – ${data.endDate} · ${data.days} hari · ${money(data.totalPrice)} · Status: ${data.status}`;
    } catch (err) {output.textContent='Reservasi tidak ditemukan atau kode akses tidak sesuai.';}
  });
  const today = new Date();
  const tomorrow = new Date(today);tomorrow.setDate(tomorrow.getDate()+1);
  const next = new Date(tomorrow);next.setDate(next.getDate()+1);
  $('#rentalStart').min=localDate(today);$('#rentalEnd').min=localDate(today);
  $('#rentalStart').value=localDate(tomorrow);$('#rentalEnd').value=localDate(next);
  $('#rentalStart').addEventListener('change',() => {
    $('#rentalEnd').min=$('#rentalStart').value;
    if ($('#rentalEnd').value < $('#rentalStart').value) $('#rentalEnd').value=$('#rentalStart').value;
  });
  syncFilters();loadRental();
})();
