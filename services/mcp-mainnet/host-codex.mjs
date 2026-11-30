// Process-isolated Codex CLI host launcher for the genuine external LLM session on X Layer 196.
// Identical isolation to host.mjs: MAINNET_OPERATOR_KEY and optional OKX_API_* stay strictly inside
// the MCP server subprocess over a one-use local Unix socket; the LLM subprocess receives ZERO keys.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { buildIsolatedEnvironments, openMainnetBridge } from './host.mjs'

async function run() {
  process.umask(0o077)
  mkdirSync('services/mcp-mainnet/.state', { recursive: true })
  mkdirSync('evidence/release-20261130/ops', { recursive: true })
  const dir = mkdtempSync('services/mcp-mainnet/.state/host-')
  const clientCwd = mkdtempSync('/tmp/sentinel-external-agent-')
  const socketPath = resolve(dir, 'm.sock')
  const tag = randomBytes(8).toString('hex')
  const transcript = `evidence/release-20261130/ops/mainnet-codex-transcript-${tag}.jsonl`
  const lastMsg = `evidence/release-20261130/ops/mainnet-codex-summary-${tag}.md`
  const bridgeScript = resolve('services/mcp-mainnet/bridge.mjs')
  const objective = readFileSync('services/mcp-mainnet/objective.txt', 'utf8')
  const codexBin = process.env.CODEX_BIN || `${process.env.HOME}/.local/bin/codex`

  let stop
  let host
  const cleanup = () => {
    stop?.()
    rmSync(dir, { force: true, recursive: true })
    rmSync(clientCwd, { force: true, recursive: true })
  }
  try {
    const envInput = { ...process.env }
    if (!envInput.MAINNET_OPERATOR_KEY && envInput.MAINNET_OPERATOR_KEY_FILE) {
      envInput.MAINNET_OPERATOR_KEY = readFileSync(envInput.MAINNET_OPERATOR_KEY_FILE, 'utf8').trim()
    }
    const envs = buildIsolatedEnvironments(envInput, socketPath)
    if (process.env.CODEX_HOME) envs.host.CODEX_HOME = process.env.CODEX_HOME
    stop = await openMainnetBridge(socketPath, envs.mcp)
    const out = openSync(transcript, 'wx', 0o600)
    console.error(`Recording mainnet Codex MCP session transcript to ${transcript}`)
    console.error(`Summary will be written to ${lastMsg}`)
    try {
      host = spawn(
        codexBin,
        [
          'exec',
          '--skip-git-repo-check',
          '--trust',
          '-C',
          clientCwd,
          '--sandbox',
          'read-only',
          '--ephemeral',
          '--json',
          '-o',
          lastMsg,
          '-c',
          'model_reasoning_effort="medium"',
          '-c',
          `mcp_servers.sentinel_mainnet.command=${JSON.stringify(process.execPath)}`,
          '-c',
          `mcp_servers.sentinel_mainnet.args=${JSON.stringify([bridgeScript])}`,
          '-c',
          `mcp_servers.sentinel_mainnet.env.SENTINEL_MAINNET_MCP_SOCKET=${JSON.stringify(socketPath)}`,
          '-c',
          'mcp_servers.sentinel_mainnet.enabled=true',
          '-c',
          'mcp_servers.sentinel_mainnet.startup_timeout_sec=30',
          objective,
        ],
        { env: envs.host, stdio: ['ignore', out, 'inherit'] },
      )
    } finally {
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

await run()
