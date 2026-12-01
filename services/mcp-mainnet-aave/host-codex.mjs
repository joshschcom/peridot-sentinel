// Process-isolated Codex CLI host launcher for the external LLM Aave V3 USDC demonstration on X Layer 196.
// Uses services/mcp-mainnet-aave/.state/host-* matching bridge.mjs. LLM subprocess receives ZERO keys.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildIsolatedAaveEnvironments, openAaveBridge } from './host.mjs'

async function run() {
  process.umask(0o077)
  mkdirSync('services/mcp-mainnet-aave/.state', { recursive: true })
  mkdirSync('evidence/release-20261130/ops', { recursive: true })
  const dir = mkdtempSync('services/mcp-mainnet-aave/.state/host-')
  const clientCwd = mkdtempSync('/tmp/sentinel-aave-agent-')
  const socketPath = resolve(dir, 'm.sock')
  const tag = randomBytes(8).toString('hex')
  const transcript = `evidence/release-20261130/ops/mainnet-aave-codex-transcript-${tag}.jsonl`
  const lastMsg = `evidence/release-20261130/ops/mainnet-aave-codex-summary-${tag}.md`
  const bridgeScript = resolve('services/mcp-mainnet-aave/bridge.mjs')
  const objective = readFileSync('services/mcp-mainnet-aave/objective.txt', 'utf8')
  const codexBin = process.env.CODEX_BIN || `${process.env.HOME}/.local/bin/codex`

  let stop
  let host
  const cleanup = () => {
    stop?.()
    rmSync(dir, { force: true, recursive: true })
    rmSync(clientCwd, { force: true, recursive: true })
  }
  try {
    const envs = buildIsolatedAaveEnvironments(process.env, socketPath)
    if (process.env.CODEX_HOME) envs.host.CODEX_HOME = process.env.CODEX_HOME
    stop = await openAaveBridge(socketPath, envs.mcp)
    const out = openSync(transcript, 'wx', 0o600)
    console.error(`Recording mainnet Aave V3 Codex MCP transcript to ${transcript}`)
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
          `mcp_servers.sentinel_aave.command=${JSON.stringify(process.execPath)}`,
          '-c',
          `mcp_servers.sentinel_aave.args=${JSON.stringify([bridgeScript])}`,
          '-c',
          `mcp_servers.sentinel_aave.env.SENTINEL_AAVE_MCP_SOCKET=${JSON.stringify(socketPath)}`,
          '-c',
          'mcp_servers.sentinel_aave.enabled=true',
          '-c',
          'mcp_servers.sentinel_aave.startup_timeout_sec=30',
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
