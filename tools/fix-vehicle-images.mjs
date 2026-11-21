// Perbaikan pemuatan foto JogjaTrans V2 (frontend saja).
// Jalankan dari root repository lewat terminal VS Code.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const path=resolve('web/v2.js');
const original=readFileSync(path,'utf8');
const replacements=[
  ["const term=`\"${name}\"`;", "const term=name;"],
  ["gsrlimit:'8'", "gsrlimit:'15'"],
  ["img.onload=()=>{fallback.remove();frame.prepend(img);const credit=", "img.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .25s ease';frame.prepend(img);img.onload=()=>{if(!frame.isConnected)return;fallback.remove();img.style.opacity='1';const credit="],
  ["img.onerror=()=>{};img.src=photo.src;", "img.onerror=()=>{img.remove()};img.src=photo.src;"],
  ["img.alt='Foto asli Toyota Avanza';img.src=photo.src;img.onload=()=>", "img.alt='Foto asli Toyota Avanza';img.onload=()=>"],
  ["hero.append(link)}});", "hero.append(link)};img.src=photo.src});"]
];
let updated=original,changed=0;
for(const [before,after] of replacements){
  const occurrences=updated.split(before).length-1;
  if(occurrences===1){updated=updated.replace(before,after);changed++;continue}
  if(occurrences===0 && updated.includes(after))continue;
  throw Error('Struktur web/v2.js berubah; patch dibatalkan untuk mencegah kerusakan: '+before.slice(0,60));
}
new Function(updated); // periksa sintaks sebelum menulis
if(updated!==original)writeFileSync(path,updated,'utf8');
console.log('Perbaikan foto JogjaTrans V2:',changed,'bagian diubah.');
console.log('Perbaikan: lazy image dipasang sebelum load, fallback aman, pencarian Commons diperluas, dan hero punya handler sebelum src.');
console.log('Selanjutnya: npm run test:frontend && npm run test:contract && git diff --check');
