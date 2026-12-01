import {DatabaseSync} from 'node:sqlite'
import {closeSync,constants,fstatSync,mkdirSync,openSync,readSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {tokenIdentity} from '../onchainos/discovery.mjs'
import {analyzeAllocationDrift} from '../mcp-alpha/allocation.mjs'

const MAX_BYTES = 65536
function portfolioId(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value)) throw Error('Invalid portfolio ID')
  return value
}
function exactFields(value,keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key))
}

export function readLocalJson(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > MAX_BYTES) throw Error('Expected a local JSON file up to 64 KiB')
    const bytes=Buffer.alloc(MAX_BYTES+1)
    let size=0
    while (size <= MAX_BYTES) {
      const n=readSync(fd,bytes,size,bytes.length-size,null)
      if (!n) break
      size+=n
    }
    if (size>MAX_BYTES) throw Error('JSON file too large')
    return JSON.parse(bytes.toString('utf8',0,size))
  } finally {closeSync(fd)}
}

function normalizeTargets(config) {
  if (!exactFields(config,['targets','thresholdBps']) || !Number.isInteger(config.thresholdBps) ||
      config.thresholdBps < 1 || config.thresholdBps > 10000 || !Array.isArray(config.targets) ||
      !config.targets.length || config.targets.length>40) throw Error('Invalid allocation targets')
  const ids=new Set()
  const targets=config.targets.map(row => {
    if (!exactFields(row,['chain','address','targetBps']) || !Number.isInteger(row.targetBps) ||
        row.targetBps<0 || row.targetBps>10000) throw Error('Invalid target weight')
    const address=tokenIdentity(row.chain,row.address)
    const id=row.chain+':'+address
    if (ids.has(id)) throw Error('Duplicate target identity')
    ids.add(id)
    return {chain:row.chain,address,targetBps:row.targetBps}
  }).sort((a,b)=>(a.chain+':'+a.address).localeCompare(b.chain+':'+b.address,'en'))
  if (targets.reduce((sum,row)=>sum+row.targetBps,0)!==10000) throw Error('Targets must total 10000 basis points')
  return {targets,thresholdBps:config.thresholdBps}
}

function evaluate(row, now) {
  let snapshot
  try {snapshot=readLocalJson(row.snapshotPath)}
  catch(e) {return {state:'unavailable',reason:e?.code==='ENOENT' ? 'holdings-file-missing' : 'holdings-file-unreadable'}}
  if (!exactFields(snapshot,['schema','portfolio','coverage','observedAt','source','holdings']) ||
      snapshot.schema!=='peridot.holdings-snapshot/v1' || snapshot.portfolio!==row.portfolio) return {state:'unavailable',reason:'snapshot-scope-mismatch'}
  if (snapshot.coverage!=='complete') return {state:'unavailable',reason:'holdings-incomplete'}
  try {
    const {observedAt,source,holdings}=snapshot
    const result=analyzeAllocationDrift({...JSON.parse(row.config),observedAt,source,holdings},now)
    const changed=result.items.some(item=>item.outsideThreshold)
    return {state:result.status==='ok' ? (changed ? 'observed-drift' : 'no-action') : result.status,
      reason:result.reason ?? (changed ? 'allocation-threshold-reached' : 'within-target-tolerance'),observation:result}
  } catch {return {state:'unavailable',reason:'invalid-holdings-observation'}}
}

export function openAllocationMonitor(path,clock=Date.now) {
  if(path!==':memory:') mkdirSync(dirname(path),{recursive:true,mode:0o700})
  const db=new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS allocation_watch (
      portfolio TEXT PRIMARY KEY, config TEXT NOT NULL, snapshotPath TEXT NOT NULL,
      intervalMinutes INTEGER NOT NULL, status TEXT NOT NULL, nextAt INTEGER);
    CREATE TABLE IF NOT EXISTS allocation_history (
      id INTEGER PRIMARY KEY, portfolio TEXT NOT NULL, evaluatedAt INTEGER NOT NULL,
      configHash TEXT NOT NULL, result TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS allocation_history_portfolio ON allocation_history(portfolio,id DESC);`)
  const sql=s=>db.prepare(s)
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {const value=fn();db.exec('COMMIT');return value}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function status(id) {
    const row=sql('SELECT * FROM allocation_watch WHERE portfolio=?').get(portfolioId(id))
    if(!row) throw Error('Unknown portfolio')
    const history=sql('SELECT evaluatedAt,configHash,result FROM allocation_history WHERE portfolio=? ORDER BY id DESC LIMIT 20').all(id)
    return {portfolio:id,status:row.status,intervalMinutes:row.intervalMinutes,nextEvaluationAt:row.nextAt===null?null:new Date(row.nextAt).toISOString(),
      targets:JSON.parse(row.config),source:'operator-supplied-local-file',history:history.map(check=>({
        evaluatedAt:new Date(check.evaluatedAt).toISOString(),configHash:check.configHash,...JSON.parse(check.result)}))}
  }
  function register(id, config, file, minutes=5) {
    portfolioId(id)
    if(!Number.isInteger(minutes)||minutes<1||minutes>1440||typeof file!=='string'||!file||file.includes('\0')) throw Error('Invalid path or interval (1–1440 minutes)')
    const snapshotPath=resolve(file), normalized=JSON.stringify(normalizeTargets(config))
    return atomic(()=>{
      const previous=sql('SELECT * FROM allocation_watch WHERE portfolio=?').get(id)
      if(previous && previous.status!=='stopped') {
        if(previous.config!==normalized||previous.snapshotPath!==snapshotPath||previous.intervalMinutes!==minutes) throw Error('Stop the schedule before changing its source or targets')
      } else {
        sql(`INSERT INTO allocation_watch VALUES(?,?,?,?,?,?) ON CONFLICT(portfolio) DO UPDATE SET config=excluded.config,
          snapshotPath=excluded.snapshotPath,intervalMinutes=excluded.intervalMinutes,status=excluded.status,nextAt=excluded.nextAt`)
          .run(id,normalized,snapshotPath,minutes,'scheduled',clock())
      }
      return status(id)
    })
  }
  function setStatus(id, next) {
    if (!['scheduled','paused','stopped'].includes(next)) throw Error('Invalid scheduler state')
    return atomic(()=>{
      const row=status(id)
      if(row.status==='stopped' && next!=='stopped') throw Error('Register a stopped schedule again')
      if(row.status!==next) sql('UPDATE allocation_watch SET status=?,nextAt=? WHERE portfolio=?').run(next,next==='scheduled'?clock():null,id)
      return status(id)
    })
  }
  function tick() {
    const ids=sql("SELECT portfolio FROM allocation_watch WHERE status='scheduled' AND nextAt<=? ORDER BY nextAt LIMIT 100").all(clock())
    let checked=0
    for(const {portfolio} of ids) {
      // The bounded local file read and both writes form one short SQLite transaction. Parallel workers check
      // nextAt inside the lock. A crash before commit leaves the job due without a partial history entry.
      atomic(()=>{
        const now=clock()
        const row=sql("SELECT * FROM allocation_watch WHERE portfolio=? AND status='scheduled' AND nextAt<=?").get(portfolio,now)
        if(!row) return
        const result=evaluate(row,now)
        const hash=createHash('sha256').update(row.config).digest('hex')
        sql('INSERT INTO allocation_history(portfolio,evaluatedAt,configHash,result) VALUES(?,?,?,?)').run(portfolio,now,hash,JSON.stringify(result))
        sql('DELETE FROM allocation_history WHERE portfolio=? AND id NOT IN (SELECT id FROM allocation_history WHERE portfolio=? ORDER BY id DESC LIMIT 128)').run(portfolio,portfolio)
        sql('UPDATE allocation_watch SET nextAt=? WHERE portfolio=?').run(now+row.intervalMinutes*60_000,portfolio)
        checked++
      })
    }
    return {checked}
  }
  return {register,setStatus,status,tick,close:()=>db.close()}
}
