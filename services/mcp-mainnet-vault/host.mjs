// Process-isolated environment builder & one-use Unix socket bridge for services/mcp-mainnet-vault.
// MAINNET_OPERATOR_KEY / MAINNET_OPERATOR_KEY_FILE stay strictly inside the MCP server subprocess;
// the external LLM host process receives ZERO keys.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

const SERVER_SCRIPT = fileURLToPath(new URL('./server.mjs', import.meta.url))

const COMMON_ENV = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'SHELL', 'TERM', 'SystemRoot']
const HOST_AUTH_ENV = ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL']
const MCP_EXTRA_ENV = [
  'MAINNET_OPERATOR_ADDRESS',
  'MAINNET_OPERATOR_KEY_FILE',
  'MAINNET_VAULT_MCP_FORK_RPC',
  'MAINNET_VAULT_MCP_MANIFEST',
  'MAINNET_MCP_MAX_GAS_PRICE_WEI',
  'MAINNET_MCP_MAX_FEE_WEI',
  'MAINNET_MCP_EXECUTE',
  'MAINNET_MCP_ALLOW_MINED_REJECTION',
]

const selectEnv = (input, names) =>
  Object.fromEntries(names.filter((k) => input[k] !== undefined && input[k] !== '').map((k) => [k, input[k]]))

export function buildIsolatedVaultEnvironments(input, socketPath) {
  const hasOperator = Boolean(input.MAINNET_OPERATOR_KEY || input.MAINNET_OPERATOR_KEY_FILE || input.MAINNET_OPERATOR_ADDRESS)
  if (!hasOperator) {
    throw Error('Set MAINNET_OPERATOR_ADDRESS, MAINNET_OPERATOR_KEY_FILE, or MAINNET_OPERATOR_KEY before launching')
  }
  const mcpEnv = {
    ...selectEnv(input, [...COMMON_ENV, ...MCP_EXTRA_ENV]),
    ...(input.MAINNET_OPERATOR_KEY ? { MAINNET_OPERATOR_KEY: input.MAINNET_OPERATOR_KEY } : {}),
  }
  const hostEnv = {
    ...selectEnv(input, [...COMMON_ENV, ...HOST_AUTH_ENV]),
    SENTINEL_VAULT_MCP_SOCKET: socketPath,
  }
  return { host: hostEnv, mcp: mcpEnv }
}

export async function openVaultBridge(socketPath, mcpEnv, serverArgs = []) {
  let backend
  let peer
  const listener = createServer((conn) => {
    if (peer) {
      conn.destroy()
      return
    }
    peer = conn
    listener.close()
    backend = spawn(process.execPath, [SERVER_SCRIPT, ...serverArgs], {
      env: mcpEnv,
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    conn.pipe(backend.stdin)
    backend.stdout.pipe(conn)
    backend.stdin.on('error', () => conn.destroy())
    backend.on('error', () => conn.destroy())
    conn.on('error', () => backend.kill())
    conn.on('close', () => backend.kill())
  })
  listener.listen(socketPath)
  await once(listener, 'listening')
  return () => {
    peer?.destroy()
    backend?.kill()
    if (listener.listening) listener.close()
  }
}
