// Public ingress only. No credentials, control-plane calls, or writes.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const curl = promisify(execFile);
const targets = [
  ['STY', 'https://jogjastay-interop-02.jogjawisata.workers.dev'],
  ['TRN', 'https://jogjatrans-interop-02.jogjawisata.workers.dev'],
  ['WIS', 'https://jogjawisata-interop-staging.vercel.app'],
];
const requireCandidateHeaders = process.argv.includes('--require-candidate-headers');
const scratch = await mkdtemp(join(tmpdir(), 'pm030-network-'));
try {
  const evidence = await Promise.all(targets.map(async ([provider, origin]) => {
    const paths = ['/', '/api/v1/health', '/api/v1/interop/capabilities'];
    if (provider === 'WIS') paths.push('/api/v1/readiness');
    const checks = await Promise.all(paths.map(async (path, index) => {
      const output = join(scratch, provider + '-' + index);
      const { stdout } = await curl('curl', ['--proto', '=https', '--max-time', '30', '--silent',
        '--show-error', '--dump-header', '-', '--output', output,
        '--header', 'Origin: https://pm030-audit.invalid', origin + path]);
      const sections = stdout.trim().split(/\r?\n\r?\n/);
      const [statusLine, ...fields] = sections.at(-1).split(/\r?\n/);
      const status = Number(statusLine.split(' ')[1]);
      const header = Object.fromEntries(fields.filter(field => field.includes(':')).map(field => {
        const colon = field.indexOf(':');
        return [field.slice(0, colon).toLowerCase(), field.slice(colon + 1).trim()];
      }));
      const expected = path.endsWith('/capabilities') ? 401 : 200;
      const credentialsExposed = header['access-control-allow-credentials'] === 'true' &&
        ['*', 'https://pm030-audit.invalid'].includes(header['access-control-allow-origin']);
      const securityHeaders = {
        nosniff: header['x-content-type-options'] === 'nosniff',
        frameDeny: header['x-frame-options'] === 'DENY' || /frame-ancestors\s+'none'/i.test(header['content-security-policy'] ?? ''),
        referrerPolicy: header['referrer-policy'] === 'strict-origin-when-cross-origin',
      };
      const body = path === '/' ? null : JSON.parse(await readFile(output, 'utf8'));
      const durableStorage = path.endsWith('/readiness') ? body.durableStorage === true && body.ready === true : null;
      const pass = status === expected && !credentialsExposed && durableStorage !== false &&
        (!path.endsWith('/health') || body.status === 'ok') &&
        (!requireCandidateHeaders || path !== '/' || Object.values(securityHeaders).every(Boolean));
      return { path, status, pass, credentialsExposed, securityHeaders, durableStorage };
    }));
    return { provider, origin, checks };
  }));
  console.log(JSON.stringify({ observedAt: new Date().toISOString(), requireCandidateHeaders, evidence }, null, 2));
  if (evidence.some(({ checks }) => checks.some(check => !check.pass))) process.exitCode = 1;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
