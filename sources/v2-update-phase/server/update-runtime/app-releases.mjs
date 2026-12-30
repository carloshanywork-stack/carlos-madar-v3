import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { constants, closeSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

const run = promisify(execFile);
export const UPDATE_PACKAGES = Object.freeze({rep:'com.madar.update.rep',admin:'com.madar.update.admin'});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const digest = value => typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
const MAX_APK=200*1024*1024;

export function migrateAppReleases(db) {
  db.transaction(()=>{
    const current=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='apk_releases'").get();
    if (current && !current.sql.includes('update_target')) {
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='legacy_v2_apk_releases'").get())
        throw Error('Legacy release archive already exists.');
      db.exec('ALTER TABLE apk_releases RENAME TO legacy_v2_apk_releases');
    }
    db.exec(`CREATE TABLE IF NOT EXISTS apk_releases (
      id INTEGER PRIMARY KEY, update_target TEXT NOT NULL CHECK(update_target IN ('rep','admin')),
      package_name TEXT NOT NULL, version_code INTEGER NOT NULL CHECK(version_code>0),
      version_name TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel='stable'),
      signer_sha256 TEXT NOT NULL CHECK(length(signer_sha256)=64),
      apk_sha256 TEXT NOT NULL CHECK(length(apk_sha256)=64), byte_size INTEGER NOT NULL CHECK(byte_size>0),
      artifact_name TEXT NOT NULL, origin TEXT NOT NULL, status TEXT NOT NULL
        CHECK(status IN ('available','retained','withdrawn')), published_by INTEGER REFERENCES users(id),
      published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, withdrawn_at TEXT,
      UNIQUE(update_target,version_code));
      CREATE UNIQUE INDEX IF NOT EXISTS update_apk_current ON apk_releases(update_target)
        WHERE status='available';
      CREATE TABLE IF NOT EXISTS update_apk_audit (
        id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL REFERENCES users(id),
        action TEXT NOT NULL, release_id INTEGER NOT NULL REFERENCES apk_releases(id),
        at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  }).immediate();
}

function readRegular(path,max=MAX_APK) {
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const st=fstatSync(fd);
    if (!st.isFile() || st.size<1 || st.size>max) fail(409,'Invalid release artifact.');
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

// The verifier tools and signer pins are supplied by the operator, never by a request.
export async function inspectApk(path,{aapt,apksigner}) {
  if (![aapt,apksigner].every(p=>typeof p==='string' && isAbsolute(p))) fail(503,'APK verification tools are not configured.');
  let badging,certs,xml;
  try {
    const options={timeout:30000,maxBuffer:8*1024*1024,encoding:'utf8'};
    [badging,certs,xml]=await Promise.all([
      run(aapt,['dump','badging',path],options),
      run(apksigner,['verify','--verbose','--print-certs',path],options),
      run(aapt,['dump','xmltree',path,'AndroidManifest.xml'],options)
    ]);
  } catch { fail(409,'APK signature or manifest verification failed.'); }
  const pkg=/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'/m.exec(badging.stdout);
  const signers=[...certs.stdout.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]+)$/gm)];
  const origin=/android:name[^\n]*="madar\.update\.origin"[^\n]*\n[^\n]*android:value[^\n]*="([^"]+)"/.exec(xml.stdout)?.[1];
  if (!pkg || signers.length!==1 || !origin || /application-debuggable/.test(badging.stdout) ||
      /android:sharedUserId/.test(xml.stdout) ||
      !/android:allowBackup[^\n]*\)=\(type 0x12\)0x0/.test(xml.stdout) ||
      !/android:usesCleartextTraffic[^\n]*\)=\(type 0x12\)0x0/.test(xml.stdout))
    fail(409,'APK must be a non-debuggable single-signer update release with an origin.');
  return {packageName:pkg[1],versionCode:Number(pkg[2]),versionName:pkg[3],
    signer:signers[0][1].toLowerCase(),origin};
}

export function validateRelease(info,target,policy,packages=UPDATE_PACKAGES) {
  const expected=policy?.[target];
  if (!expected || !digest(expected.signer) || typeof expected.origin!=='string')
    fail(503,'Independent release policy is not configured.');
  let url;
  try { url=new URL(expected.origin); } catch { fail(503,'Invalid release origin policy.'); }
  if (url.protocol!=='https:' || url.origin!==expected.origin || url.hostname.endsWith('.invalid') ||
      url.hostname.endsWith('.ts.net') || url.hostname==='localhost')
    fail(503,'An approved independent HTTPS origin is required.');
  if (info.packageName!==packages[target] || info.signer!==expected.signer ||
      info.origin!==expected.origin || !Number.isSafeInteger(info.versionCode) ||
      info.versionCode<1 || info.versionCode>2100000000 || !info.versionName || info.versionName.length>80)
    fail(409,'APK identity, signer, origin or version does not match the update policy.');
}

export function mountAppReleases(app,auth,db,config) {
  const root=config?.root;
  const packages=config?.packages??UPDATE_PACKAGES;
  const authorize=(req,target)=>{
    const actor=auth.authenticate(req);
    if (!Object.hasOwn(packages,target)) fail(404,'Unknown application.');
    if (actor.role!=='admin' && !(actor.role==='rep' && target==='rep')) fail(403,'Access denied.');
    return actor;
  };
  const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
  const metadata=r=>({id:r.id,target:r.update_target,packageName:r.package_name,versionCode:r.version_code,
    versionName:r.version_name,channel:r.channel,signerCertificateSha256:r.signer_sha256,
    apkSha256:r.apk_sha256,sizeBytes:r.byte_size,publishedAt:r.published_at,status:r.status});
  const current=target=>{
    const row=db.prepare("SELECT * FROM apk_releases WHERE update_target=? AND status='available'").get(target);
    if (!row) return null;
    try {
      validateRelease({packageName:row.package_name,versionCode:row.version_code,versionName:row.version_name,
        signer:row.signer_sha256,origin:row.origin},target,config?.policy,packages);
      return row;
    } catch { return null; }
  };
  const audit=(actor,action,id)=>db.prepare('INSERT INTO update_apk_audit(actor_id,action,release_id) VALUES(?,?,?)').run(actor.id,action,id);
  const dirs=()=>{
    if (!root || !isAbsolute(root)) fail(503,'Release storage is not configured.');
    for (const path of [root,join(root,'incoming'),join(root,'artifacts')]) {
      if (!lstatSync(path,{throwIfNoEntry:false})?.isDirectory() || realpathSync(path)!==path ||
          (lstatSync(path).mode & 0o077))
        fail(503,'Release directories must be private regular directories.');
    }
  };
  app.get('/api/v3/app-releases',route((req,res)=>{
    const actor=auth.authenticate(req);
    if (!['admin','rep'].includes(actor.role)) fail(403,'Access denied.');
    const targets=actor.role==='admin'?['rep','admin']:['rep'];
    res.json({releases:targets.map(target=>({target,release:current(target)?metadata(current(target)):null}))});
  }));
  app.get('/api/v3/app-releases/history',route((req,res)=>{
    const actor=auth.authenticate(req);
    if (actor.role!=='admin') fail(403,'Administrator required.');
    const before=req.query.before===undefined?Number.MAX_SAFE_INTEGER:Number(req.query.before);
    if (!Number.isSafeInteger(before) || before<1) fail(400,'Invalid history cursor.');
    const rows=db.prepare('SELECT * FROM apk_releases WHERE id<? ORDER BY id DESC LIMIT 101').all(before);
    res.json({releases:rows.slice(0,100).map(metadata),next:rows.length>100?rows[99].id:null});
  }));
  app.get('/api/v3/app-releases/:target/status',route((req,res)=>{
    authorize(req,req.params.target);
    const row=current(req.params.target);
    res.json(row?{available:true,artifactType:'release',sizeBytes:row.byte_size,releaseMetadata:{
      sourceRevision:'update-release',sourceTreeDirty:false,builtAt:row.published_at,
      buildType:'release',...metadata(row)}}:{available:false,artifactType:'missing'});
  }));
  app.get('/api/v3/app-releases/:target/download',route((req,res)=>{
    authorize(req,req.params.target);
    const row=current(req.params.target);
    if (!row) fail(404,'No valid release is available.');
    dirs();
    if (row.artifact_name!==row.apk_sha256+'.apk' || !digest(row.apk_sha256)) fail(409,'Invalid artifact reference.');
    let bytes;
    try { bytes=readRegular(join(root,'artifacts',row.artifact_name)); } catch { fail(409,'Release artifact unavailable.'); }
    if (bytes.length!==row.byte_size || hash(bytes)!==row.apk_sha256) fail(409,'Release integrity mismatch.');
    res.set({'Content-Type':'application/vnd.android.package-archive',
      'Content-Disposition':`attachment; filename="madar-new-${row.update_target}-${row.version_code}.apk"`,
      'X-Content-SHA256':row.apk_sha256,'Content-Length':String(bytes.length)}).send(bytes);
  }));
  app.post('/api/v3/app-releases/:target/publish',route(async(req,res)=>{
    const actor=auth.authenticate(req);
    if (actor.role!=='admin') fail(403,'Administrator required.');
    const target=req.params.target;
    if (!Object.hasOwn(packages,target)) fail(404,'Unknown application.');
    dirs();
    const policy=config?.policy;
    if (!policy?.[target]) fail(503,'Release policy is not configured.');
    let bytes;
    try { bytes=readRegular(join(root,'incoming',target+'.apk')); } catch { fail(409,'Staged APK is unavailable.'); }
    const tmp=await mkdtemp(join(root,'incoming','verify-'));
    try {
      const candidate=join(tmp,'candidate.apk');
      await writeFile(candidate,bytes,{mode:0o600,flag:'wx'});
      const info=await inspectApk(candidate,config.tools??{});
      validateRelease(info,target,policy,packages);
      const sha=hash(bytes), artifact=sha+'.apk', destination=join(root,'artifacts',artifact);
      try { await writeFile(destination,bytes,{mode:0o600,flag:'wx'}); }
      catch(error) {
        if (error.code!=='EEXIST' || hash(readRegular(destination))!==sha) fail(409,'Artifact storage conflict.');
      }
      const release=db.transaction(()=>{
        const max=db.prepare('SELECT MAX(version_code) AS n FROM apk_releases WHERE update_target=?').get(target).n??0;
        if (info.versionCode<=max) fail(409,'Version code must increase for this application.');
        db.prepare("UPDATE apk_releases SET status='retained' WHERE update_target=? AND status='available'").run(target);
        const id=Number(db.prepare(`INSERT INTO apk_releases(update_target,package_name,version_code,version_name,
          channel,signer_sha256,apk_sha256,byte_size,artifact_name,origin,status,published_by)
          VALUES(?,?,?,?,'stable',?,?,?,?,?,'available',?)`).run(target,info.packageName,info.versionCode,
          info.versionName,info.signer,sha,bytes.length,artifact,info.origin,actor.id).lastInsertRowid);
        audit(actor,'published',id);
        return metadata(db.prepare('SELECT * FROM apk_releases WHERE id=?').get(id));
      }).immediate();
      res.status(201).json({release});
    } finally { await rm(tmp,{recursive:true,force:true}); }
  }));
  app.post('/api/v3/app-releases/:target/:id/withdraw',route((req,res)=>{
    const actor=auth.authenticate(req);
    if (actor.role!=='admin') fail(403,'Administrator required.');
    const id=Number(req.params.id), target=req.params.target;
    if (!Object.hasOwn(packages,target) || !Number.isSafeInteger(id) || id<1) fail(400,'Invalid release.');
    const row=db.transaction(()=>{
      const r=db.prepare('SELECT * FROM apk_releases WHERE id=? AND update_target=?').get(id,target);
      if (!r) fail(404,'Release not found.');
      if (r.status!=='withdrawn') {
        db.prepare("UPDATE apk_releases SET status='withdrawn',withdrawn_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
        audit(actor,'withdrawn',id);
      }
      return metadata(db.prepare('SELECT * FROM apk_releases WHERE id=?').get(id));
    }).immediate();
    res.json({release:row});
  }));
}

