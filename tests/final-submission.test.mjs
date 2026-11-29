import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {DatabaseSync} from 'node:sqlite';

const js=readFileSync('web/v2.js','utf8');
const rust=readFileSync('src/lib.rs','utf8');
const schema=readFileSync('db/schema.sql','utf8');

test('frontend date validation executes real calendar checks, including leap years',()=>{
  const line=js.split('\n').find(x=>x.trim().startsWith('const validDate ='));
  assert.ok(line);
  const validate=runInNewContext(line+'\nvalidDate');
  for(const day of ['2026-02-28','2028-02-29','2026-12-31'])assert.equal(validate(day),true,day);
  for(const day of ['2026-02-30','2026-02-29','2026-04-31','2026-13-01','2026-00-01','2026-01-00','2026-2-01','2026-02-28T00:00:00Z','',null])assert.equal(validate(day),false,String(day));
  assert.ok(js.includes('const validDay=validDate;'),'Partner links share the same calendar validation');
});

test('lookup maintenance executes the actual Rust SQL, retains active counters, and bounds deletion',()=>{
  const query=rust.match(/db\.prepare\("(DELETE FROM rental_lookup_limits[^"]+)"\)/)?.[1];
  assert.ok(query);
  const db=new DatabaseSync(':memory:');
  try{
    db.exec(schema);
    const insert=db.prepare('INSERT INTO rental_lookup_limits(request_key,window_id,attempts) VALUES(?,?,?)');
    for(let i=0;i<250;i++)insert.run('old-'+i,10,1);
    insert.run('boundary',56,4);
    insert.run('active',200,15);
    const clean=db.prepare(query);
    assert.equal(Number(clean.run({'?1':56}).changes),200);
    assert.equal(Number(clean.run({'?1':56}).changes),50);
    assert.equal(Number(clean.run({'?1':56}).changes),0);
    const kept=db.prepare('SELECT request_key,attempts FROM rental_lookup_limits ORDER BY request_key').all();
    assert.deepEqual(kept.map(x=>[x.request_key,x.attempts]),[['active',15],['boundary',4]]);
    assert.ok(db.prepare("PRAGMA index_list(rental_lookup_limits)").all().some(x=>x.name==='idx_rental_lookup_window'));
    db.exec(schema);
  }finally{db.close()}
});
