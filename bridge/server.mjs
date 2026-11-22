import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCopilotClient, summarizeWithCopilot, validateSummaryInput } from './copilot.mjs';

const MAX_BODY_BYTES = 200_000;
const DEFAULT_PORT = 43171;

function send(res, status, data) {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function authorized(header, token) {
  const supplied = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
  const actual = Buffer.from(supplied);
  const expected = Buffer.from(token);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function readJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw Object.assign(new Error('Expected application/json.'), { status: 415 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON body.'), { status: 400 }); }
}

export function createBridgeServer({ client, token }) {
  if (!token) throw new Error('A bridge token is required.');
  return createServer(async (req, res) => {
    if (!authorized(req.headers.authorization, token)) {
      send(res, 401, { error: 'Bridge token was rejected. Check extension options.' });
      return;
    }
    try {
      if (req.method === 'GET' && req.url === '/models') {
        const models = await client.listModels();
        send(res, 200, { models: models.map(model => model.id).filter(id => typeof id === 'string') });
        return;
      }
      if (req.method !== 'POST' || req.url !== '/summarize') {
        send(res, 404, { error: 'Unknown endpoint.' });
        return;
      }
      const body = await readJson(req);
      try { validateSummaryInput(body); }
      catch (error) { send(res, 400, { error: error.message }); return; }
      const controller = new AbortController();
      const onClose = () => { if (!res.writableEnded) controller.abort(); };
      res.on('close', onClose);
      try {
        const summary = await summarizeWithCopilot(client, body, controller.signal);
        send(res, 200, { summary });
      } finally {
        res.off('close', onClose);
      }
    } catch (error) {
      send(res, error?.status ?? 502, { error: error instanceof Error ? error.message : 'Copilot request failed.' });
    }
  });
}

async function loadToken() {
  const directory = join(homedir(), '.gfm-fold');
  const path = join(directory, 'bridge-token');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try { await writeFile(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error?.code !== 'EEXIST') throw error; }
  return (await readFile(path, 'utf8')).trim();
}

export async function startBridge({ port = Number(process.env.GFM_FOLD_BRIDGE_PORT || DEFAULT_PORT) } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('GFM_FOLD_BRIDGE_PORT must be a valid TCP port.');
  const token = await loadToken();
  const client = await createCopilotClient();
  const server = createBridgeServer({ client, token });
  try { await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve)); }
  catch (error) { await client.stop(); throw error; }
  console.log(`Bridge listening at http://127.0.0.1:${port}`);
  console.log(`Bridge token for extension options: ${token}`);
  console.log('Keep this terminal open while using summaries.');
  const shutdown = () => server.close(() => { void client.stop().finally(() => process.exit(0)); });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startBridge().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
