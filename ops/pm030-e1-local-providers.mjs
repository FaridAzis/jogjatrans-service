// Serve the real providers on the exact loopback ports used by the E1 fixtures.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { loadFixtureDb } from './pm030-local-d1.mjs';

const [stay, trans, buildDir]=process.argv.slice(2);
const {QA_TOKEN,QA_OTHER}=process.env;
if (!stay || !trans || !buildDir || ![QA_TOKEN,QA_OTHER].every(x=>x?.startsWith('local-saga-fixture-only-'))) {
  throw Error('Pass exact provider source and reviewed build paths with synthetic credentials');
}
const common={
  host:'127.0.0.1',
  compatibilityDate:'2026-11-01',
  d1Databases:{DB:'e1-local-disposable'},
  outboundService:()=>new Response('External network disabled', {status:503}),
};
const {outputFiles}=await build({
  entryPoints:[resolve(stay,'src/worker.mjs')], bundle:true, format:'esm', write:false,
});
const stayWorker=new Miniflare(convertV4MiniflareOptions({
  ...common, port:8781,
  modules:true, script:outputFiles[0].text,
  bindings:{
    LODGING_INTEROP_ENABLED:'true',
    LODGING_SIMULATED_PAYMENT_ENABLED:'true',
    LODGING_OFFER_SIGNING_KEY:'local-only-e1-stay-signing-key-1234567890',
  },
}));
const transWorker=new Miniflare(convertV4MiniflareOptions({
  ...common, port:8782, modulesRoot:resolve(buildDir),
  modules:[
    {type:'ESModule',path:resolve(buildDir,'index.js')},
    {type:'CompiledWasm',path:resolve(buildDir,'index_bg.wasm')},
  ],
  bindings:{
    INTEROP_SIMULATED_PAYMENT_ENABLED:'true',
    INTEROP_PARTNER_WISATA_TOKEN:QA_TOKEN,
    INTEROP_PARTNER_HOTEL_TOKEN:QA_OTHER,
    INTEROP_OFFER_SIGNING_KEY:'local-only-e1-trans-signing-key-1234567890',
  },
}));
try {
  const stayDb=await stayWorker.getD1Database('DB');
  await loadFixtureDb(stayDb,stay,['schema.sql','seed.sql']);
  const hash=createHash('sha256').update(QA_TOKEN).digest('hex');
  await stayDb.prepare('INSERT INTO api_clients(name,token_hash,token_prefix) VALUES (?,?,?)')
    .bind('fixture-wisata',hash,'local').run();
  await loadFixtureDb(await transWorker.getD1Database('DB'),trans,['schema.sql']);
  console.log('E1 local provider databases ready');
  await new Promise(resolve=>{
    process.once('SIGINT',resolve);
    process.once('SIGTERM',resolve);
  });
} finally {
  await Promise.all([stayWorker.dispose(),transWorker.dispose()]);
}
