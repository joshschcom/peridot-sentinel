// Process-isolated host launcher for the genuine external LLM session on X Layer 196.
// The LLM host process receives ONLY Claude auth + a one-use local Unix socket.
// MAINNET_OPERATOR_KEY and optional OKX_API_* credentials stay strictly inside the MCP server process.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, mkdirSync, mkdtempSync, openSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { once } from 'node:events'

const SERVER_SCRIPT = fileURLToPath(new URL('./server.mjs', import.meta.url))

const COMMON_ENV = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'SHELL', 'TERM', 'SystemRoot']
const HOST_AUTH_ENV = ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL']
const QUOTE_ENV = ['OKX_API_KEY', 'OKX_API_SECRET', 'OKX_API_PASSPHRASE']
const MCP_EXTRA_ENV = [
  'MAINNET_OPERATOR_ADDRESS',
  'MAINNET_MCP_FORK_RPC',
  'MAINNET_MCP_MANIFEST',
  'MAINNET_MCP_VERCEL_ORIGIN',
  'MAINNET_MCP_MAX_GAS_PRICE_WEI',
  'MAINNET_MCP_MAX_FEE_WEI',
  'MAINNET_MCP_EXECUTE',
  'MAINNET_MCP_ALLOW_MINED_REJECTION',
]

function selectEnv(input, names) {
  return Object.fromEntries(names.filter((k) => input[k] !== undefined && input[k] !== '').map((k) => [k, input[k]]))
}

export function buildIsolatedEnvironments(input, socketPath) {
  const operatorKey = input.MAINNET_OPERATOR_KEY
  const operatorAddr = input.MAINNET_OPERATOR_ADDRESS
  if (!operatorKey && !operatorAddr) {
    throw Error('Set MAINNET_OPERATOR_ADDRESS (read-only) or MAINNET_OPERATOR_KEY (with MAINNET_MCP_EXECUTE=1) before launching')
  }
  const mcpEnv = {
    ...selectEnv(input, [...COMMON_ENV, ...QUOTE_ENV, ...MCP_EXTRA_ENV]),
    ...(operatorKey ? { MAINNET_OPERATOR_KEY: operatorKey } : {}),
  }
  const hostEnv = {
    ...selectEnv(input, [...COMMON_ENV, ...HOST_AUTH_ENV]),
    SENTINEL_MAINNET_MCP_SOCKET: socketPath,
  }
  return { host: hostEnv, mcp: mcpEnv }
}

export async function openMainnetBridge(socketPath, mcpEnv, serverArgs = []) {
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

async function run() {
  process.umask(0o077)
  mkdirSync('services/mcp-mainnet/.state', { recursive: true })
  mkdirSync('evidence/release-20261130/ops', { recursive: true })
  const dir = mkdtempSync('services/mcp-mainnet/.state/host-')
  const socketPath = resolve(dir, 'm.sock')
  const transcript = `evidence/release-20261130/ops/mainnet-claude-transcript-${randomBytes(8).toString('hex')}.ndjson`
  let stop
  let host
  const cleanup = () => {
    stop?.()
    rmSync(dir, { force: true, recursive: true })
  }
  try {
    const envs = buildIsolatedEnvironments(process.env, socketPath)
    stop = await openMainnetBridge(socketPath, envs.mcp)
    const tools = [
      'mainnet_read_account',
      'mainnet_read_grant',
      'mainnet_okx_quote',
      'mainnet_simulate_swap',
      'mainnet_execute_swap',
      'mainnet_receipt',
      'mainnet_test_unauthorized',
    ].map((s) => `mcp__sentinel_mainnet__${s}`)
    const input = openSync('services/mcp-mainnet/objective.txt', 'r')
    const out = openSync(transcript, 'wx', 0o600)
    console.error(`Recording mainnet Claude MCP session transcript to ${transcript}`)
    try {
      host = spawn(
        'claude',
        [
          '-p',
          '--mcp-config',
          'services/mcp-mainnet/claude.mcp.json',
          '--strict-mcp-config',
          '--permission-mode',
          'dontAsk',
          '--tools',
          '',
          '--allowedTools',
          ...tools,
          '--output-format',
          'stream-json',
          '--verbose',
        ],
        { env: envs.host, stdio: [input, out, 'inherit'] },
      )
    } finally {
      closeSync(input)
      closeSync(out)
    }
    const quit = () => host.kill('SIGTERM')
    process.once('SIGINT', quit)
    process.once('SIGTERM', quit)
    try {
      const [code] = await once(host, 'exit')
      process.exitCode = code ?? 1
    } finally {
      process.off('SIGINT', quit)
      process.off('SIGTERM', quit)
    }
  } finally {
    cleanup()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run()
