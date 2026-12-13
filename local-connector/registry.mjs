import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync, openSync, closeSync, rmSync, realpathSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';

export const home = () => resolve(process.env.RELAY_LOCAL_HOME || join(homedir(), '.relay-connector'));
export function registry(dir = home()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const db = new DatabaseSync(join(dir, 'sessions.sqlite'));
  chmodSync(join(dir, 'sessions.sqlite'), 0o600);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS sessions(
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, providerSessionId TEXT, cwd TEXT NOT NULL,
      name TEXT NOT NULL, model TEXT, permissionMode TEXT NOT NULL, room TEXT NOT NULL,
      origin TEXT NOT NULL, agentId TEXT NOT NULL UNIQUE, token TEXT NOT NULL,
      status TEXT DEFAULT 'offline', lastSeen TEXT
    );
    CREATE TABLE IF NOT EXISTS deliveries(
      agentId TEXT NOT NULL, id TEXT NOT NULL, item TEXT NOT NULL, state TEXT NOT NULL,
      result TEXT, updatedAt TEXT NOT NULL, PRIMARY KEY(agentId,id)
    );
  `);
  const now = () => new Date().toISOString();
  return {
    dir, close: () => db.close(),
    list: () => db.prepare('SELECT id,provider,providerSessionId,cwd,name,model,permissionMode,room,origin,agentId,status,lastSeen FROM sessions ORDER BY id').all(),
    all: () => db.prepare('SELECT * FROM sessions ORDER BY id').all(),
    get: (id) => db.prepare('SELECT * FROM sessions WHERE id=?').get(id),
    add: (s) => db.prepare(`INSERT INTO sessions
      (id,provider,providerSessionId,cwd,name,model,permissionMode,room,origin,agentId,token)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(s.id,s.provider,s.providerSessionId ?? null,s.cwd,s.name,
        s.model ?? null,s.permissionMode,s.room,s.origin,s.agentId,s.token),
    remove: (id) => {
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM deliveries WHERE agentId=(SELECT agentId FROM sessions WHERE id=?)').run(id);
        db.prepare('DELETE FROM sessions WHERE id=?').run(id);
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    },
    setContext: (id, sid) => db.prepare('UPDATE sessions SET providerSessionId=? WHERE id=?').run(sid,id),
    presence: (id, status) => db.prepare('UPDATE sessions SET status=?,lastSeen=? WHERE id=?').run(status,now(),id),
    enqueue: (agentId,item) => db.prepare("INSERT OR IGNORE INTO deliveries(agentId,id,item,state,updatedAt) VALUES(?,?,?,'queued',?)")
      .run(agentId,item.id,JSON.stringify(item),now()),
    next: (agentId) => db.prepare("SELECT * FROM deliveries WHERE agentId=? AND state IN ('queued','result','posted') ORDER BY rowid LIMIT 1").get(agentId),
    set: (agentId,id,state,result = null) => {
      if (state === 'done') {
        db.prepare("UPDATE deliveries SET state='done',item='{}',result=NULL,updatedAt=? WHERE agentId=? AND id=?").run(now(),agentId,id);
        db.prepare("DELETE FROM deliveries WHERE agentId=? AND state='done' AND rowid NOT IN (SELECT rowid FROM deliveries WHERE agentId=? AND state='done' ORDER BY rowid DESC LIMIT 1000)").run(agentId,agentId);
      } else db.prepare('UPDATE deliveries SET state=?,result=?,updatedAt=? WHERE agentId=? AND id=?').run(state,result,now(),agentId,id);
    },
    recover: () => db.prepare("UPDATE deliveries SET state='result',result=?,updatedAt=? WHERE state='running'")
      .run(JSON.stringify({ error: true, text: 'The connector restarted during this turn. It was not run again automatically.' }),now()),
  };
}

export function lock(dir) {
  const path = join(dir, 'connector.lock');
  let fd;
  try { fd = openSync(path, 'wx', 0o600); }
  catch (e) {
    if (e.code === 'EEXIST') throw Error('Connector lock exists. Stop the other instance first; after a crash, remove the stale lock only after verifying no listener is running.');
    throw e;
  }
  writeFileSync(fd, String(process.pid)); closeSync(fd);
  return () => rmSync(path, {force:true});
}

export function keypair(dir) {
  const path = join(dir,'device-private.pem');
  let privateKey;
  try { privateKey = createPrivateKey(readFileSync(path)); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    privateKey = generateKeyPairSync('ed25519').privateKey;
    writeFileSync(path,privateKey.export({ type:'pkcs8',format:'pem' }),{mode:0o600,flag:'wx'});
  }
  chmodSync(path,0o600);
  if (privateKey.asymmetricKeyType !== 'ed25519') throw Error('Expected an Ed25519 device key.');
  return { privateKey, publicKey: createPublicKey(privateKey).export({type:'spki',format:'der'}).toString('base64url') };
}
export function checkedCwd(cwd) {
  const path = realpathSync(resolve(cwd));
  if (!statSync(path).isDirectory()) throw Error('Session cwd must be an existing local directory.');
  return path;
}
