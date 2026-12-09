import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';
const SUPABASE_URL = 'https://pqwnswhmncfkhepghkex.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Ix5pHV52--qWr-UhfWKGRw_ocCcPIXS';

function prompt(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (!hidden) {
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer.trim());
      });
    } else {
      process.stdout.write(question);
      const stdin = process.stdin;
      stdin.setRawMode(true);
      stdin.resume();
      stdin.setEncoding('utf8');
      let password = '';
      const onData = (ch) => {
        if (ch === '\n' || ch === '\r' || ch === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          rl.close();
          resolve(password);
        } else if (ch === '\u0003') {
          process.exit(1);
        } else if (ch === '\u007f' || ch === '\b') {
          if (password.length > 0) password = password.slice(0, -1);
        } else {
          password += ch;
        }
      };
      stdin.on('data', onData);
    }
  });
}

function logResult(id, desc, expected, actual, pass) {
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id}: ${desc} | Expected: ${expected} | Actual: ${actual}`);
}

async function main() {
  console.log('=== Phase 5 Live JWT Authentication Verification ===\n');

  const emailA = await prompt('TEST USER A Email: ');
  const passA = await prompt('TEST USER A Password (masked): ', true);
  const emailB = await prompt('TEST USER B Email: ');
  const passB = await prompt('TEST USER B Password (masked): ', true);

  const clientA = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  const clientB = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  const { data: authA, error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA });
  if (errA || !authA.session?.access_token) {
    console.error('Failed to authenticate TEST USER A:', errA?.message);
    process.exit(1);
  }
  const { data: authB, error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB });
  if (errB || !authB.session?.access_token) {
    console.error('Failed to authenticate TEST USER B:', errB?.message);
    process.exit(1);
  }

  const uidA = authA.user.id;
  const uidB = authB.user.id;
  const tokenA = authA.session.access_token;
  const tokenB = authB.session.access_token;

  // Test C: User A
  const resA = await fetch(`${BACKEND_URL}/api/test/protected`, {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const bodyA = await resA.json();
  logResult('TEST C', 'User A protected route', `200 & ${uidA}`, `${resA.status} & ${bodyA?.data?.user?.id}`, resA.status === 200 && bodyA?.data?.user?.id === uidA);

  // Test D: User B
  const resB = await fetch(`${BACKEND_URL}/api/test/protected`, {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  const bodyB = await resB.json();
  logResult('TEST D', 'User B protected route', `200 & ${uidB}`, `${resB.status} & ${bodyB?.data?.user?.id}`, resB.status === 200 && bodyB?.data?.user?.id === uidB);

  // Test E: Identity mismatch / spoofing prevention
  const resSpoof = await fetch(`${BACKEND_URL}/api/test/protected?user_id=${uidB}`, {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const bodySpoof = await resSpoof.json();
  logResult('TEST E', 'User A spoofing User B via query', `Still returns ${uidA}`, `${bodySpoof?.data?.user?.id}`, resSpoof.status === 200 && bodySpoof?.data?.user?.id === uidA);

  await clientA.auth.signOut();
  await clientB.auth.signOut();
  console.log('\n=== Done ===');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
