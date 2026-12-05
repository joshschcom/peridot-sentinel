import { createServer } from 'node:http';
import { observe } from './chain.mjs';
import { fetchOwnerJobHistory } from './job-history-bridge.mjs';

/** Aggregate status is public. Mutating routes require the separately configured signed-control handler. */
export function createRunnerServer(store, control, { fetchJobHistory } = {}) {
  return createServer(async (request, response) => {
    response.setHeader('cache-control','no-store');
    response.setHeader('content-type','application/json; charset=utf-8');
    try {
      if (request.method === 'GET' && request.url === '/v1/status') {
        response.end(JSON.stringify(store.health()));
        return;
      }
      if (control && await control(request, response, { store, observe, fetchJobHistory })) return;
      response.writeHead(404);
      response.end(JSON.stringify({error:'Not found'}));
    } catch {
      if (!response.headersSent) response.writeHead(500);
      response.end(JSON.stringify({error:'Runner request failed'}));
    }
  });
}

export async function createConfiguredRunnerServer(store, env = process.env) {
  const control = env.SENTINEL_RUNNER_WEB_CONTROL === '1' ? (await import('./web-control.mjs')).handleControl : undefined;
  const loopbackUrl = env.SENTINEL_AUTOMATION_RUNNER_LOOPBACK_URL;
  const fetchJobHistory = loopbackUrl
    ? (snapshot) => fetchOwnerJobHistory(snapshot, { baseUrl: loopbackUrl })
    : undefined;
  return createRunnerServer(store, control, { fetchJobHistory });
}
