'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createServer } = require('../server.cjs');

const out = path.resolve(process.argv[2] || 'output/zodiac-review/v3/request-replay');
fs.mkdirSync(out, { recursive: true });

function providerServer() {
  let calls = 0;
  return http.createServer(async (req, res) => {
    calls += 1;
    let body = '';
    for await (const chunk of req) body += chunk;
    if (calls === 1) {
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
    if (calls === 2) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'replay-ok',
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              status: 'completed',
              content: [{ type: 'output_text', text: '{"target":2}' }],
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'replay-format', status: 'completed', output: [] }));
  });
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

function requestBody(endpoint, requestId, logicalActionId, attemptNumber) {
  return {
    endpoint,
    model: 'replay-model',
    apiKey: 'local-test-key',
    messages: [{ role: 'user', content: 'return the requested action' }],
    maxTokens: 4096,
    purpose: 'game-action',
    gameId: 'v3-replay-game',
    requestId,
    logicalActionId,
    attemptNumber,
    action: { task: 'vote', seat: 1, round: 1, voteProtocolVersion: 1, allowedTargets: [2] },
  };
}

async function post(base, body) {
  const response = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

(async () => {
  const provider = providerServer();
  const endpoint = await listen(provider);
  const log = [];
  const app = createServer({
    allowLoopbackUpstream: true,
    gameRequestTimeoutMs: 50,
    agentLogger: (entry) => log.push(JSON.parse(JSON.stringify(entry))),
    recoverVideoJobs: false,
  });
  const base = await listen(app);
  const logicalActionId = 'logical-v3-timeout-retry';
  const first = await post(base, requestBody(endpoint, 'request-timeout-1', logicalActionId, 0));
  const second = await post(base, requestBody(endpoint, 'request-timeout-2', logicalActionId, 1));
  const third = await post(base, requestBody(endpoint, 'request-format-1', 'logical-v3-format', 0));
  const rows = log.map((entry) => ({
    event: entry.event,
    code: entry.code,
    requestId: entry.requestId,
    logicalActionId: entry.logicalActionId,
    attemptNumber: entry.attemptNumber,
    failureType: entry.failureType,
    timeoutPhase: entry.timeoutPhase,
  }));
  const report = {
    scenarios: {
      timeout: { response: first, retriedResponse: second },
      malformedProviderResponse: { response: third },
    },
    logRows: rows,
    checks: {
      timeoutRecorded: rows.some(
        (row) => row.logicalActionId === logicalActionId && row.code === 'UPSTREAM_TIMEOUT',
      ),
      retrySharesLogicalId: rows.some(
        (row) =>
          row.logicalActionId === logicalActionId &&
          row.requestId === 'request-timeout-2' &&
          row.attemptNumber === 1,
      ),
      timeoutClassified: rows.some(
        (row) => row.logicalActionId === logicalActionId && row.failureType === 'timeout',
      ),
      formatResponseDidNotBecomeSuccess: third.status !== 200 || !third.body?.choices?.[0],
    },
  };
  fs.writeFileSync(path.join(out, 'request-replay.json'), JSON.stringify(report, null, 2));
  app.closeAllConnections();
  app.close();
  provider.close();
  if (!Object.values(report.checks).every(Boolean)) process.exitCode = 1;
})().catch((error) => {
  fs.writeFileSync(path.join(out, 'request-replay-error.txt'), error.stack || String(error));
  console.error(error.stack || error);
  process.exitCode = 1;
});
