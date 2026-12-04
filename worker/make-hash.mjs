// Usage: node make-hash.mjs          prints the value for ADMIN_HASH
//        node make-hash.mjs --put    also stores it in Cloudflare as ADMIN_HASH
// The password is typed hidden and asked twice.
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

function ask(label) {
  return new Promise((resolve) => {
    process.stdout.write(label);
    const stdin = process.stdin;
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    let v = '';
    const on = (c) => {
      for (const ch of c) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', on); process.stdout.write('\n'); return resolve(v); }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(1); }
        if (ch === '\u007f' || ch === '\b') v = v.slice(0, -1); else v += ch;
      }
    };
    stdin.on('data', on);
  });
}

const pw = await ask('New admin password (10+ characters, hidden): ');
if (pw.length < 10) { console.error('Too short.'); process.exit(1); }
if (pw !== (await ask('Type it again: '))) { console.error('They do not match.'); process.exit(1); }
const salt = randomBytes(16), it = 100000;
const line = 'pbkdf2$' + it + '$' + salt.toString('hex') + '$' + pbkdf2Sync(pw, salt, it, 32, 'sha256').toString('hex');

if (process.argv.includes('--put')) {
  const r = spawnSync('npx', ['wrangler', 'secret', 'put', 'ADMIN_HASH'], { input: line, stdio: ['pipe', 'inherit', 'inherit'] });
  process.exit(r.status || 0);
}
console.log('\n' + line);
