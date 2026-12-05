// Optional owner-authenticated monitoring controls. This module has no transaction client.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getAddress, verifyMessage, zeroAddress } from 'viem';

const ttl = 5 * 60_000;
const maxBytes = 8192;
const operations = ['enroll','status','pause','resume'];
function reject(reason, status = 400) { throw Object.assign(new Error(reason), { httpStatus:status }); }
function address(value) {
  try { const a = getAddress(value); if (a !== zeroAddress) return a.toLowerCase(); } catch {}
  return reject('Expected a nonzero EVM address.');
}
function checkKeys(body, permitted) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some(k => !permitted.includes(k))) reject('Invalid monitoring request.');
}
function scope(body) {
  const operation = body.operation;
  if (!operations.includes(operation)) reject('Unknown monitoring operation.');
  const fields = ['action','operation','owner','account'];
  if (operation === 'enroll') fields.push('operator','intervalMinutes','mode','portfolioHash');
  checkKeys(body, fields);
  const normalized = {operation,owner:address(body.owner),account:address(body.account)};
  if (operation === 'enroll') {
    const operator = address(body.operator);
    if (operator === normalized.owner || !Number.isInteger(body.intervalMinutes) || body.intervalMinutes < 5 ||
        body.intervalMinutes > 1440 || !['advisory','approval-required'].includes(body.mode) ||
        typeof body.portfolioHash !== 'string' || !/^0x[0-9a-f]{64}$/i.test(body.portfolioHash)) reject('Invalid schedule or portfolio.');
    Object.assign(normalized,{operator,intervalMinutes:body.intervalMinutes,mode:body.mode,portfolioHash:body.portfolioHash.toLowerCase()});
  }
  return normalized;
}
function messageFor(c) {
  const input = c.scope;
  const lines = ['Peridot Sentinel monitoring request', 'Application: '+c.origin, 'Network: X Layer testnet (1952)',
    'Operation: '+input.operation,'Wallet owner: '+input.owner,'Sentinel account: '+input.account];
  if (input.operation === 'enroll') lines.push('Repay operator: '+input.operator,'Mode: '+input.mode,
    'Interval (minutes): '+input.intervalMinutes,'Portfolio hash: '+input.portfolioHash);
  lines.push('This signature controls monitoring only. No transaction, transfer or financial grant is authorized.',
    'Expires: '+new Date(c.expires).toISOString(),'Request: '+c.nonce);
  return lines.join('\n');
}
function challengeKey(db) {
  db.exec('CREATE TABLE IF NOT EXISTS web_control_instance (id INTEGER PRIMARY KEY CHECK(id=1), csrfKey BLOB NOT NULL); CREATE TABLE IF NOT EXISTS web_control_used (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  const read = db.prepare('SELECT csrfKey FROM web_control_instance WHERE id=1');
  const existing = read.get();
  if (existing) return existing.csrfKey;
  db.prepare('INSERT OR IGNORE INTO web_control_instance VALUES(1,?)').run(randomBytes(32));
  return read.get().csrfKey;
}
export async function control(body,{store,observe,origin,now=Date.now,fetchJobHistory}) {
  if (typeof origin !== 'string' || !URL.canParse(origin) || new URL(origin).origin !== origin ||
    !(origin.startsWith('https://') || ['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname) && origin.startsWith('http://'))) {
    reject('The operator has not configured the application origin.',503);
  }
  const key = challengeKey(store.db);
  const mac = encoded => createHmac('sha256',key).update(encoded).digest();
  if (body?.action === 'challenge') {
    const c = {scope:scope(body),origin,expires:now()+ttl,nonce:randomBytes(24).toString('hex')};
    const encoded = Buffer.from(JSON.stringify(c)).toString('base64url');
    return {challengeId:encoded+'.'+mac(encoded).toString('base64url'),message:messageFor(c),expiresAt:new Date(c.expires).toISOString()};
  }
  checkKeys(body,['action','challengeId','signature']);
  if (body.action !== 'confirm' || typeof body.challengeId !== 'string' || body.challengeId.length>3000 ||
      typeof body.signature !== 'string' || !/^0x[0-9a-f]{130}$/i.test(body.signature)) reject('Invalid signature request.');
  const parts = body.challengeId.split('.');
  const tag = Buffer.from(parts[1]??'','base64url');
  if (parts.length!==2 || tag.length!==32 || !timingSafeEqual(mac(parts[0]),tag)) reject('Invalid challenge.',403);
  const c = JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
  if (origin!==c.origin || c.expires<=now()) reject('Monitoring request expired or belongs to another application.',403);
  const s=c.scope;
  if (!await verifyMessage({address:s.owner,message:messageFor(c),signature:body.signature}).catch(()=>false)) reject('Owner signature did not match.',403);
  if (c.expires<=now()) reject('Monitoring request expired.',403);
  // Burn a verified request before any RPC or asynchronous mutation, across workers and restarts.
  store.db.prepare('DELETE FROM web_control_used WHERE expires<=?').run(now());
  if (!store.db.prepare('INSERT OR IGNORE INTO web_control_used VALUES(?,?)').run(c.nonce,c.expires).changes) reject('Request already used.',409);
  let snapshot;
  if (s.operation==='enroll') snapshot = await store.enroll(s,observe);
  else {
    const enrolled=store.snapshot(s.account);
    if (!enrolled || enrolled.owner.toLowerCase()!==s.owner) reject('No matching owner enrollment.',403);
    snapshot = s.operation==='status' ? enrolled : await store.setStatus(s.account,s.operation==='pause'?'paused':'monitoring',observe);
  }
  const jobHistory = typeof fetchJobHistory === 'function' ? await fetchJobHistory(snapshot).catch(() => undefined) : undefined;
  return { snapshot, ...(jobHistory ? { jobHistory } : {}) };
}

export async function handleControl(req,res,context) {
  if (req.url!=='/v1/control') return false;
  function reply(status,result) {
    res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(result));
  }
  try {
    if (req.method!=='POST') reject('POST required.',405);
    if (!req.headers['content-type']?.startsWith('application/json')) reject('JSON required.',415);
    const origin=process.env.SENTINEL_RUNNER_APP_ORIGIN;
    if (!origin || req.headers.origin!==origin) reject('Application origin did not match.',403);
    const chunks=[];let size=0;
    for await(const chunk of req){ size+=chunk.length;if(size>maxBytes)reject('Request too large.',413);chunks.push(chunk); }
    let body;
    try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{reject('Invalid JSON.');}
    reply(200,await control(body,{...context,origin}));
  } catch(e) {reply(e.httpStatus??409,{error:e.httpStatus?e.message:'Account or schedule could not be verified. Refresh its status and try again.'});}
  return true;
}
