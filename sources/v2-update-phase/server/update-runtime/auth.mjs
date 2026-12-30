import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

export const UPDATE_ROLES = Object.freeze(['admin','rep','workshop']);
const storageRole = role => role === 'workshop' ? 'operations' : role;

const digest = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const passwordHash = (password, salt = randomBytes(16).toString('hex')) =>
  salt + ':' + scryptSync(password, salt, 64).toString('hex');
const validPassword = (password, encoded) => {
  const [salt, hash] = String(encoded).split(':');
  if (!salt || !hash || !/^[a-f0-9]{128}$/.test(hash)) return false;
  return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(passwordHash(password, salt).split(':')[1], 'hex'));
};

export function migrateUpdateAuth(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS update_credentials (
      user_id INTEGER PRIMARY KEY REFERENCES users(id), password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS update_role_grants (
      user_id INTEGER PRIMARY KEY REFERENCES users(id), role TEXT NOT NULL CHECK(role IN ('admin','rep','workshop')));
    CREATE TABLE IF NOT EXISTS update_activation (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), token_hash TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS update_sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS update_attempts (
      bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, until_ms INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS update_native_refresh (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
      device_id TEXT NOT NULL, session_hash TEXT NOT NULL, expires INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0, family TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS update_auth_audit (
      id INTEGER PRIMARY KEY, action TEXT NOT NULL, user_id INTEGER, at_ms INTEGER NOT NULL);`);
  // Only previously provisioned update credentials for the two unchanged roles are retained.
  // Historical operations accounts require an explicit workshop grant.
  db.exec(`INSERT OR IGNORE INTO update_role_grants(user_id,role)
    SELECT u.id,u.role FROM users u JOIN update_credentials c ON c.user_id=u.id
    WHERE u.role IN ('admin','rep')`);
}

export function issueOwnerActivation(db, now = Date.now()) {
  const value = token();
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM update_credentials LIMIT 1').get()) fail(409, 'Activation already closed.');
    db.prepare('INSERT OR REPLACE INTO update_activation VALUES(1,?,?)').run(digest(value), now + 15 * 60_000);
  }).immediate();
  return value;
}

export function createUpdateAuth(db, { origin, nativeSigningKey, now = Date.now } = {}) {
  const parsed = new URL(origin);
  if (parsed.origin !== origin || parsed.protocol !== 'https:') throw new Error('An exact HTTPS web origin is required.');
  const audit = (action, id = null) => db.prepare('INSERT INTO update_auth_audit(action,user_id,at_ms) VALUES(?,?,?)').run(action,id,now());
  const guardOrigin = req => {
    if (req.get('origin') !== origin) fail(403, 'Origin denied.');
  };
  function limit(req) {
    const key = digest(String(req.ip ?? 'unknown'));
    const current = now();
    db.transaction(() => {
      const row = db.prepare('SELECT * FROM update_attempts WHERE bucket=?').get(key);
      if (row && row.until_ms > current && row.count >= 8) fail(429, 'Too many attempts.');
      db.prepare(`INSERT INTO update_attempts VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET
        count=excluded.count,until_ms=excluded.until_ms`).run(key,
          row && row.until_ms > current ? row.count + 1 : 1,
          row && row.until_ms > current ? row.until_ms : current + 300_000);
    }).immediate();
  }
  const clearLimit = req => db.prepare('DELETE FROM update_attempts WHERE bucket=?').run(digest(String(req.ip ?? 'unknown')));
  const profile = row => ({ id: row.id, login: row.username, role: row.update_role,
    permissionCodes: row.update_role === 'admin' ? ['directory.manage','approvals.manage','conflicts.manage',
      'diagnostics.read','devices.manage','audit.read','workshop.production','maintenance.manage',
      'finance.manage','users.manage','payroll.manage'] : row.update_role === 'workshop' ? ['workshop.production'] : [] });
  function authenticate(req) {
    const bearer = /^Bearer ([A-Za-z0-9_.-]{43,8192})$/.exec(req.get('authorization') ?? '')?.[1];
    const cookie = (req.headers.cookie ?? '').split(';').map(s=>s.trim())
      .find(s=>s.startsWith('__Host-madar_update='))?.slice('__Host-madar_update='.length);
    const value = bearer || cookie;
    if (!value || (!bearer && !/^[A-Za-z0-9_-]{43}$/.test(value))) fail(401, 'Authentication required.');
    if (!bearer && !['GET','HEAD','OPTIONS'].includes(req.method)) guardOrigin(req);
    const row = db.prepare(`SELECT u.*,g.role AS update_role FROM update_sessions s JOIN users u ON u.id=s.user_id
      JOIN update_credentials c ON c.user_id=u.id JOIN update_role_grants g ON g.user_id=u.id
      AND u.role=CASE g.role WHEN 'workshop' THEN 'operations' ELSE g.role END WHERE s.token_hash=? AND s.expires>?
      AND u.active=1 AND u.deleted_at IS NULL`).get(digest(value),now());
    if (!row) fail(401, 'Session expired.');
    if (row.update_role==='rep' && !bearer &&
      !/^\/api\/v3\/(?:auth\/(?:me|logout)|app-releases(?:\/rep\/(?:status|download))?)(?:\?|$)/.test(req.originalUrl))
      fail(403, 'Representative web access is limited to application downloads.');
    return { ...profile(row), sessionHash: digest(value) };
  }
  function setup(req) {
    guardOrigin(req); limit(req);
    const { login, password, passwordConfirmation, activationToken } = req.body ?? {};
    if (typeof login !== 'string' || !/^[\p{L}\p{N}._-]{3,80}$/u.test(login) ||
      typeof password !== 'string' || password.length < 12 || password.length > 256 ||
      password !== passwordConfirmation || typeof activationToken !== 'string' || activationToken.length !== 43)
      fail(400, 'Invalid setup details.');
    const result = db.transaction(() => {
      const activation = db.prepare('SELECT * FROM update_activation WHERE singleton=1').get();
      if (!activation || activation.expires <= now() || activation.token_hash !== digest(activationToken) ||
        db.prepare('SELECT 1 FROM update_credentials LIMIT 1').get()) fail(403, 'Activation unavailable.');
      const result = db.prepare("INSERT INTO users(username,password_hash,full_name,role) VALUES(?,'!update-only',?,'admin')").run(login,login);
      const id = Number(result.lastInsertRowid);
      db.prepare('INSERT INTO update_credentials VALUES(?,?)').run(id,passwordHash(password));
      db.prepare("INSERT INTO update_role_grants VALUES(?,'admin')").run(id);
      db.prepare('DELETE FROM update_activation').run(); audit('owner_activated',id);
      return { success: true };
    }).immediate();
    clearLimit(req);
    return result;
  }
  function login(req, res) {
    guardOrigin(req); limit(req);
    const { login, password } = req.body ?? {};
    if (typeof login !== 'string' || login.length > 160 || typeof password !== 'string' || password.length > 256)
      fail(401, 'Invalid credentials.');
    const row = db.prepare(`SELECT u.*,g.role AS update_role,c.password_hash AS update_hash FROM users u JOIN update_credentials c
      ON c.user_id=u.id JOIN update_role_grants g ON g.user_id=u.id
      AND u.role=CASE g.role WHEN 'workshop' THEN 'operations' ELSE g.role END
      WHERE u.username=? AND u.active=1 AND u.deleted_at IS NULL AND g.role IN ('admin','workshop','rep')`).get(login);
    const dummy = '00000000000000000000000000000000:' + '0'.repeat(128);
    if (!validPassword(password,row?.update_hash ?? dummy) || !row) fail(401, 'Invalid credentials.');
    const value = token();
    db.prepare('INSERT INTO update_sessions VALUES(?,?,?)').run(digest(value),row.id,now()+8*3600_000);
    audit('login',row.id);
    clearLimit(req);
    res.cookie('__Host-madar_update',value,{ secure:true,httpOnly:true,sameSite:'strict',path:'/',maxAge:8*3600_000 });
    return { status:'authenticated', accessToken:'cookie-session' };
  }
  function nativeGuard(req) {
    if (!nativeSigningKey || Buffer.byteLength(nativeSigningKey) < 32)
      fail(503, 'Native session signing is not configured.');
    if (req.get('origin') || req.get('x-madar-native-client') !== 'android')
      fail(403, 'Native client required.');
    limit(req);
  }
  function issueNative(row, deviceId, family = token()) {
    const seconds = Math.floor(now()/1000);
    const access = jwt.sign({ sub:String(row.id), exp:seconds+3600, iat:seconds, jti:token(),
      aud:'madar-update-native', device:deviceId }, nativeSigningKey, { algorithm:'HS256' });
    const lease = jwt.sign({ sub:String(row.id), exp:seconds+14*86400, iat:seconds, jti:token(),
      aud:'madar-update-offline', device:deviceId }, nativeSigningKey, { algorithm:'HS256' });
    const refresh = token(), hash = digest(access);
    db.prepare('INSERT INTO update_sessions VALUES(?,?,?)').run(hash,row.id,now()+3600_000);
    db.prepare('INSERT INTO update_native_refresh VALUES(?,?,?,?,?,0,?)')
      .run(digest(refresh),row.id,deviceId,hash,now()+30*86400_000,family);
    let assignedRegions=[];
    try { assignedRegions=JSON.parse(row.assigned_regions_json??'[]'); } catch {}
    return { success:true, token:access, refreshToken:refresh, offlineLease:lease,
      rep:{ id:row.id, username:row.username, fullName:row.full_name, role:'rep',
        assignedRegions:Array.isArray(assignedRegions)?assignedRegions:[] },
      policy:{ tokenType:'Bearer', offlineLeaseDurationDays:14, refreshTokenDurationDays:30 } };
  }
  function nativeLogin(req) {
    nativeGuard(req);
    const { username, password, deviceId } = req.body ?? {};
    if (typeof username !== 'string' || username.length > 80 || typeof password !== 'string' ||
        password.length > 256 || typeof deviceId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(deviceId))
      fail(400, 'Invalid native login details.');
    const row=db.prepare(`SELECT u.*,c.password_hash AS update_hash FROM users u JOIN update_credentials c
      ON c.user_id=u.id JOIN update_role_grants g ON g.user_id=u.id
      WHERE u.username=? AND u.active=1 AND u.deleted_at IS NULL AND u.role='rep' AND g.role='rep'`).get(username);
    const dummy='00000000000000000000000000000000:'+'0'.repeat(128);
    if (!validPassword(password,row?.update_hash ?? dummy) || !row) fail(401,'Invalid credentials.');
    const result=db.transaction(() => {
      db.prepare(`DELETE FROM update_sessions WHERE token_hash IN
        (SELECT session_hash FROM update_native_refresh WHERE user_id=? AND device_id=?)`).run(row.id,deviceId);
      db.prepare('DELETE FROM update_native_refresh WHERE user_id=? AND device_id=?').run(row.id,deviceId);
      return issueNative(row,deviceId);
    }).immediate();
    audit('native_login',row.id); clearLimit(req); return result;
  }
  function nativeRefresh(req) {
    nativeGuard(req);
    const { deviceId, refreshToken }=req.body ?? {};
    if (typeof deviceId !== 'string' || typeof refreshToken !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(refreshToken)) fail(400,'Invalid refresh details.');
    const result=db.transaction(() => {
      const r=db.prepare(`SELECT r.*,u.username,u.full_name,u.role,u.active,u.deleted_at,u.assigned_regions_json
        FROM update_native_refresh r JOIN users u ON u.id=r.user_id
        JOIN update_credentials c ON c.user_id=u.id JOIN update_role_grants g ON g.user_id=u.id AND g.role='rep' WHERE r.token_hash=? AND r.device_id=?`)
        .get(digest(refreshToken),deviceId);
      if (!r) return null;
      if (r.used || r.expires<=now() || !r.active || r.deleted_at || r.role!=='rep') {
        db.prepare(`DELETE FROM update_sessions WHERE token_hash IN
          (SELECT session_hash FROM update_native_refresh WHERE family=?)`).run(r.family);
        db.prepare('DELETE FROM update_native_refresh WHERE family=?').run(r.family);
        return null;
      }
      db.prepare('UPDATE update_native_refresh SET used=1 WHERE token_hash=?').run(r.token_hash);
      db.prepare('DELETE FROM update_sessions WHERE token_hash=?').run(r.session_hash);
      return issueNative({id:r.user_id,username:r.username,full_name:r.full_name,assigned_regions_json:r.assigned_regions_json},deviceId,r.family);
    }).immediate();
    if (!result) fail(401,'Refresh session unavailable.');
    clearLimit(req); return result;
  }
  function createAccount(req, actor, syncEmployee) {
    if (actor.role!=='admin') fail(403,'Administrator required.');
    const {login,fullName,role,regions,password,passwordConfirmation}=req.body??{};
    if (typeof login!=='string' || !/^[\p{L}\p{N}._-]{3,80}$/u.test(login) ||
      typeof fullName!=='string' || fullName.trim().length<3 || fullName.length>160 ||
      !UPDATE_ROLES.includes(role) ||
      !Array.isArray(regions) || regions.length>100 || regions.some(r=>typeof r!=='string'||!r.trim()||r.length>160) ||
      (role==='rep' && !regions.length) || typeof password!=='string' || password.length<12 ||
      password.length>256 || password!==passwordConfirmation) fail(400,'Invalid account details.');
    return db.transaction(() => {
      if (db.prepare('SELECT 1 FROM users WHERE username=?').get(login)) fail(409,'Login already exists.');
      const result=db.prepare(`INSERT INTO users(username,password_hash,full_name,role,assigned_regions_json)
        VALUES(?,'!update-only',?,?,?)`).run(login,fullName.trim(),storageRole(role),JSON.stringify(regions));
      const id=Number(result.lastInsertRowid);
      db.prepare('INSERT INTO update_credentials VALUES(?,?)').run(id,passwordHash(password));
      db.prepare('INSERT INTO update_role_grants VALUES(?,?)').run(id,role);
      syncEmployee(db,db.prepare('SELECT * FROM users WHERE id=?').get(id),{actorId:actor.id,audit:true});
      audit('account_created',id);
      return {id,role};
    }).immediate();
  }
  function provision(req, actor, userId) {
    const {password,passwordConfirmation,role}=req.body ?? {};
    if (actor.role!=='admin') fail(403,'Administrator required.');
    if (!Number.isSafeInteger(userId) || userId<1 || typeof password!=='string' ||
        password.length<12 || password.length>256 || password!==passwordConfirmation)
      fail(400,'Invalid credential details.');
    return db.transaction(() => {
      const user=db.prepare('SELECT id,role FROM users WHERE id=? AND active=1 AND deleted_at IS NULL').get(userId);
      const grant=db.prepare('SELECT role FROM update_role_grants WHERE user_id=?').get(userId);
      const selected=role??grant?.role;
      if (!UPDATE_ROLES.includes(selected) || user?.role!==storageRole(selected))
        fail(403,'An explicit approved role matching the historical account is required.');
      if (!user) fail(404,'Active user unavailable.');
      db.prepare(`INSERT INTO update_credentials VALUES(?,?) ON CONFLICT(user_id)
        DO UPDATE SET password_hash=excluded.password_hash`).run(userId,passwordHash(password));
      db.prepare(`INSERT INTO update_role_grants VALUES(?,?) ON CONFLICT(user_id)
        DO UPDATE SET role=excluded.role`).run(userId,selected);
      db.prepare('DELETE FROM update_sessions WHERE user_id=?').run(userId);
      db.prepare('DELETE FROM update_native_refresh WHERE user_id=?').run(userId);
      audit('credential_provisioned',userId);
      return {success:true};
    }).immediate();
  }
  return { authenticate, setup, login, nativeLogin, nativeRefresh, provision, createAccount, status: () => ({ setupRequired: Boolean(
    db.prepare('SELECT 1 FROM update_activation WHERE expires>?').get(now()) &&
    !db.prepare('SELECT 1 FROM update_credentials LIMIT 1').get()) }),
    me: req => ({ profile: (({sessionHash, ...p}) => p)(authenticate(req)) }),
    logout: (req,res) => {
      const actor = authenticate(req);
      db.prepare('DELETE FROM update_sessions WHERE token_hash=?').run(actor.sessionHash);
      audit('logout',actor.id); res.clearCookie('__Host-madar_update',{secure:true,httpOnly:true,sameSite:'strict',path:'/'});
      return { success:true };
    } };
}
