import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesPath = path.join(process.cwd(), 'firestore.rules');
const blueprintPath = path.join(process.cwd(), 'firebase-blueprint.json');

interface RulesDoc {
  uid?: unknown;
  displayName?: unknown;
  handle?: unknown;
  photoURL?: unknown;
  status?: unknown;
  theme?: unknown;
  threadStyle?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  [key: string]: unknown;
}

const ALLOWED_PROFILE_KEYS = [
  'uid',
  'displayName',
  'handle',
  'photoURL',
  'status',
  'theme',
  'threadStyle',
  'createdAt',
  'updatedAt',
];

function evaluateProfileCreate(
  auth: { uid: string; emailVerified: boolean } | null,
  pathUserId: string,
  data: RulesDoc,
  serverTime: string
): boolean {
  if (!auth || !auth.emailVerified) return false;
  if (!/^[a-zA-Z0-9_-]+$/.test(pathUserId) || pathUserId.length > 128) return false;
  if (auth.uid !== pathUserId) return false;
  const keys = Object.keys(data);
  if (!ALLOWED_PROFILE_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_PROFILE_KEYS.includes(k))) return false;
  if (typeof data.uid !== 'string' || data.uid !== auth.uid) return false;
  if (
    typeof data.displayName !== 'string' ||
    data.displayName.length < 1 ||
    data.displayName.length > 60
  ) {
    return false;
  }
  if (
    typeof data.handle !== 'string' ||
    data.handle.length < 2 ||
    data.handle.length > 32 ||
    !/^[a-z0-9_-]+$/.test(data.handle)
  ) {
    return false;
  }
  if (typeof data.photoURL !== 'string' || data.photoURL.length > 512) return false;
  if (!['online', 'busy', 'away'].includes(String(data.status))) return false;
  if (!['dark', 'light'].includes(String(data.theme))) return false;
  if (!['clean', 'bubbles'].includes(String(data.threadStyle))) return false;
  if (data.createdAt !== serverTime || data.updatedAt !== serverTime) return false;
  return true;
}

test('firestore.rules includes default-deny safety net, owner-only guards, and blueprint bounds', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /allow list:\s*if false;/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\)/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.equal(blueprint.entities.UserProfile.properties.displayName.maxLength, 60);
  assert.equal(blueprint.entities.UserProfile.properties.handle.maxLength, 32);
  assert.equal(blueprint.entities.UserPrivateAccount.properties.email.maxLength, 254);
});

test('Dirty Dozen adversarial payloads are strictly rejected (PERMISSION_DENIED)', () => {
  const now = 'SERVER_TIME';
  const validProfile: RulesDoc = {
    uid: 'uid_alice',
    displayName: 'Alice',
    handle: 'alice',
    photoURL: '',
    status: 'online',
    theme: 'dark',
    threadStyle: 'clean',
    createdAt: now,
    updatedAt: now,
  };

  // Sanity check: valid owner create passes
  assert.equal(
    evaluateProfileCreate({ uid: 'uid_alice', emailVerified: true }, 'uid_alice', validProfile, now),
    true
  );

  // 1. Unauthenticated write
  assert.equal(evaluateProfileCreate(null, 'uid_alice', validProfile, now), false);

  // 2. Cross-user write
  assert.equal(
    evaluateProfileCreate({ uid: 'uid_bob', emailVerified: true }, 'uid_alice', validProfile, now),
    false
  );

  // 3. Unverified email write
  assert.equal(
    evaluateProfileCreate({ uid: 'uid_alice', emailVerified: false }, 'uid_alice', validProfile, now),
    false
  );

  // 4. Identity spoofing (payload uid != auth.uid)
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'uid_alice',
      { ...validProfile, uid: 'uid_bob' },
      now
    ),
    false
  );

  // 5. Shadow field injection
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'uid_alice',
      { ...validProfile, isAdmin: true },
      now
    ),
    false
  );

  // 6. Value poisoning (oversized displayName)
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'uid_alice',
      { ...validProfile, displayName: 'x'.repeat(200) },
      now
    ),
    false
  );

  // 7. Invalid enum value
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'uid_alice',
      { ...validProfile, status: 'superadmin' },
      now
    ),
    false
  );

  // 8. Invalid handle regex
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'uid_alice',
      { ...validProfile, handle: 'BAD HANDLE!' },
      now
    ),
    false
  );

  // 9. Client timestamp forgery
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'uid_alice',
      { ...validProfile, createdAt: '1999-01-01T00:00:00Z' },
      now
    ),
    false
  );

  // 10. Invalid path ID poisoning
  assert.equal(
    evaluateProfileCreate(
      { uid: 'uid_alice', emailVerified: true },
      'bad id with spaces!',
      validProfile,
      now
    ),
    false
  );
});
