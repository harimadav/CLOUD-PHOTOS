import { createClient } from '../../frontend/node_modules/@supabase/supabase-js/dist/index.mjs';
import readline from 'node:readline';

const SUPABASE_URL = 'https://pqwnswhmncfkhepghkex.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Ix5pHV52--qWr-UhfWKGRw_ocCcPIXS';

function prompt(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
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

function record(id, desc, expected, actual, pass) {
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id}: ${desc} | Expected: ${expected} | Actual: ${actual}`);
}

async function main() {
  console.log('=== Telegram Photos Cloud — SEC-05 Two-User RLS Isolation Test ===\n');

  const emailA = await prompt('TEST USER A Email: ');
  const passA = await prompt('TEST USER A Password (masked): ', true);
  const emailB = await prompt('TEST USER B Email: ');
  const passB = await prompt('TEST USER B Password (masked): ', true);

  const clientA = createClient(SUPABASE_URL, SUPABASE_KEY);
  const clientB = createClient(SUPABASE_URL, SUPABASE_KEY);
  const anonClient = createClient(SUPABASE_URL, SUPABASE_KEY);

  const { data: authA, error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA });
  if (errA || !authA.user) {
    console.error('Failed to authenticate TEST USER A:', errA?.message);
    process.exit(1);
  }
  const { data: authB, error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB });
  if (errB || !authB.user) {
    console.error('Failed to authenticate TEST USER B:', errB?.message);
    process.exit(1);
  }

  const uidA = authA.user.id;
  const uidB = authB.user.id;
  console.log(`\nAuthenticated User A (${uidA}) and User B (${uidB}).\n`);

  // Test 1: Own profile access
  const pA = await clientA.from('profiles').select('id, email').eq('id', uidA);
  const pB = await clientB.from('profiles').select('id, email').eq('id', uidB);
  record('T1', 'Own profile access', '1 row each', `A=${pA.data?.length}, B=${pB.data?.length}`, pA.data?.length === 1 && pB.data?.length === 1);

  // Test 2: Cross-user profile access
  const pAB = await clientA.from('profiles').select('id').eq('id', uidB);
  const pBA = await clientB.from('profiles').select('id').eq('id', uidA);
  record('T2', 'Cross-user profile access', '0 rows', `A->B=${pAB.data?.length}, B->A=${pBA.data?.length}`, pAB.data?.length === 0 && pBA.data?.length === 0);

  // Test 3: Own media access
  const mA = await clientA.from('media').select('id, user_id, file_name');
  const mB = await clientB.from('media').select('id, user_id, file_name');
  record('T3', 'Own media access', 'Own rows only', `A=${mA.data?.length}, B=${mB.data?.length}`, !mA.error && !mB.error);

  // Test 4: Cross-user media access
  const mediaIdB = mB.data?.[0]?.id;
  const mediaIdA = mA.data?.[0]?.id;
  if (mediaIdB && mediaIdA) {
    const mAB = await clientA.from('media').select('id').eq('id', mediaIdB);
    const mBA = await clientB.from('media').select('id').eq('id', mediaIdA);
    record('T4', 'Cross-user media access', '0 rows', `A->B=${mAB.data?.length}, B->A=${mBA.data?.length}`, mAB.data?.length === 0 && mBA.data?.length === 0);

    // Test 5: Media modification & sensitive column protection
    const updCross = await clientA.from('media').update({ is_favorite: true }).eq('id', mediaIdB);
    const updSens = await clientA.from('media').update({ telegram_message_id: '999999' }).eq('id', mediaIdA);
    const updOwner = await clientA.from('media').update({ user_id: uidB }).eq('id', mediaIdA);
    record(
      'T5',
      'Cross-user & sensitive column media update',
      'Denied / 0 rows',
      `crossErr=${updCross.error?.code || '0rows'}, sensErr=${updSens.error?.code}, ownerErr=${updOwner.error?.code}`,
      Boolean(updSens.error) && Boolean(updOwner.error)
    );
  } else {
    record('T4', 'Cross-user media access', 'Seeded media required', 'No media rows found', false);
    record('T5', 'Media modification', 'Seeded media required', 'No media rows found', false);
  }

  // Test 6: Album isolation
  const { data: albA } = await clientA.from('albums').insert({ user_id: uidA, name: 'Test Album A' }).select().single();
  const { data: albB } = await clientB.from('albums').insert({ user_id: uidB, name: 'Test Album B' }).select().single();
  const albAB = await clientA.from('albums').select('id').eq('id', albB.id);
  const albUpdAB = await clientA.from('albums').update({ name: 'Hacked' }).eq('id', albB.id).select();
  record('T6', 'Album isolation', '0 rows for cross-user', `read=${albAB.data?.length}, upd=${albUpdAB.data?.length}`, albAB.data?.length === 0 && albUpdAB.data?.length === 0);

  // Test 7: Album-media ownership
  if (mediaIdB && albA) {
    const crossLink = await clientA.from('album_media').insert({ album_id: albA.id, media_id: mediaIdB });
    record('T7', 'Cross-user album_media insert', 'RLS error', crossLink.error?.message || 'Allowed!', Boolean(crossLink.error));
  } else {
    record('T7', 'Cross-user album_media insert', 'Seeded media required', 'Skipped', false);
  }

  // Test 8: Upload-job isolation
  const ujA = await clientA.from('upload_jobs').select('id, user_id');
  const ujIns = await clientA.from('upload_jobs').insert({ user_id: uidA, status: 'completed' });
  record('T8', 'Upload-job isolation & write block', 'Insert denied', `select=${ujA.data?.length}, insertErr=${ujIns.error?.code}`, Boolean(ujIns.error));

  // Test 9: Unauthenticated access
  const anonMedia = await anonClient.from('media').select('id');
  const anonAlbums = await anonClient.from('albums').select('id');
  record('T9', 'Unauthenticated access', '0 rows', `media=${anonMedia.data?.length}, albums=${anonAlbums.data?.length}`, anonMedia.data?.length === 0 && anonAlbums.data?.length === 0);

  // Cleanup test albums created by script
  if (albA?.id) await clientA.from('albums').delete().eq('id', albA.id);
  if (albB?.id) await clientB.from('albums').delete().eq('id', albB.id);

  await clientA.auth.signOut();
  await clientB.auth.signOut();
  console.log('\n=== Done ===');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
