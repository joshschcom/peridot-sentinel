// Stdio-to-Unix-socket bridge for the isolated LLM host subprocess (Spark Vault MCP).
// Holds ZERO keys and ZERO credentials.
import { createConnection } from 'node:net'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.state', import.meta.url))
const socket = process.env.SENTINEL_VAULT_MCP_SOCKET ?? ''
if (!socket.startsWith(`${root}/host-`) || !/^\/host-[a-zA-Z0-9]+\/m\.sock$/.test(socket.slice(root.length))) {
  throw Error('Expected private mainnet vault MCP socket')
}
const remote = createConnection(socket)
process.stdin.pipe(remote)
remote.pipe(process.stdout)
remote.on('error', () => {
  process.stderr.write('Mainnet Vault MCP socket unavailable\n')
  process.exitCode = 1
  process.stdin.destroy()
})
remote.on('close', () => process.stdin.destroy())
