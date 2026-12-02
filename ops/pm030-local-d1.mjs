import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function loadFixtureDb(db, source, files) {
  // SQL trigger bodies can contain their own semicolons.
  const schema=files.map(name=>readFileSync(join(source,'db',name),'utf8')).join('\n');
  const statements=JSON.parse(execFileSync('python3',['-c',`
import json, sqlite3, sys
buffer, statements = '', []
for line in sys.stdin:
    buffer += line
    if sqlite3.complete_statement(buffer):
        statements.append(buffer)
        buffer = ''
assert not any(line.strip() and not line.lstrip().startswith('--') for line in buffer.splitlines())
print(json.dumps(statements))
`], {input:schema,encoding:'utf8'}));
  await db.batch(statements.map(statement=>db.prepare(statement)));
}
