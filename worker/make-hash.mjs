// Usage: node worker/make-hash.mjs   (asks for a password, prints the value for ADMIN_HASH)
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('New admin password (10+ characters): ', (pw) => {
  rl.close();
  if (pw.length < 10) { console.error('Too short.'); process.exit(1); }
  const salt = randomBytes(16), it = 100000;
  console.log('\npbkdf2$' + it + '$' + salt.toString('hex') + '$' + pbkdf2Sync(pw, salt, it, 32, 'sha256').toString('hex'));
});
