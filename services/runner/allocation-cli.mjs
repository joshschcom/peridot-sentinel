import {join} from 'node:path'
import {homedir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {openAllocationMonitor,readLocalJson} from './allocation-monitor.mjs'

const help = `node services/runner/allocation-cli.mjs <command>
  register ID TARGETS.json HOLDINGS.json [INTERVAL_MINUTES]
  tick                           Check due schedules once
  watch                          Check due schedules every 15 seconds
  status ID                      Show targets, schedule and latest 20 evaluations
  pause|resume|stop ID            Change one local schedule
Set SENTINEL_ALLOCATION_DB to choose the SQLite file.`
async function main() {
  const [cmd,...args]=process.argv.slice(2)
  if(!cmd||cmd==='--help'){console.log(help);return}
  process.umask(0o077)
  const store=openAllocationMonitor(process.env.SENTINEL_ALLOCATION_DB ?? join(homedir(),'.local/state/peridot-runner/allocations.sqlite'))
  let result
  try {
    if(cmd==='register' && [3,4].includes(args.length)) result=store.register(args[0],readLocalJson(args[1]),args[2],args[3]===undefined?5:Number(args[3]))
    else if(cmd==='status' && args.length===1) result=store.status(args[0])
    else if(['pause','resume','stop'].includes(cmd)&&args.length===1) result=store.setStatus(args[0],{pause:'paused',resume:'scheduled',stop:'stopped'}[cmd])
    else if(cmd==='tick'&&!args.length) result=store.tick()
    else if(cmd==='watch'&&!args.length) {
      const controller=new AbortController(), stop=()=>controller.abort()
      process.once('SIGINT',stop);process.once('SIGTERM',stop)
      try {
        while(!controller.signal.aborted) {
          store.tick()
          try{await delay(15_000,undefined,{signal:controller.signal})}catch(e){if(!controller.signal.aborted) throw e}
        }
      } finally {process.off('SIGINT',stop);process.off('SIGTERM',stop)}
      return
    } else throw Error(help)
    console.log(JSON.stringify(result,null,2))
  } finally {store.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
