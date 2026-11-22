import { pathToFileURL } from 'node:url';
import { createCopilotClient, summarizeWithCopilot, validateSummaryInput } from './copilot.mjs';

const MAX_REQUEST_BYTES = 512_000;
const MAX_RESPONSE_BYTES = 1_000_000;

export function encodeFrame(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  if (body.length > MAX_RESPONSE_BYTES) throw new Error('Native response is too large.');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  return Buffer.concat([header, body]);
}

export function readFrame(input) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let length;
    const cleanup = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('close', onEnd);
      input.off('error', onError);
    };
    const fail = error => { cleanup(); reject(error); };
    const onError = error => fail(error);
    const onEnd = () => fail(new Error('Native request ended before a complete message arrived.'));
    const onData = chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (length === undefined && buffer.length >= 4) {
        length = buffer.readUInt32LE(0);
        if (!length || length > MAX_REQUEST_BYTES) { fail(new Error('Native request is too large or empty.')); return; }
      }
      if (length !== undefined && buffer.length >= length + 4) {
        if (buffer.length !== length + 4) { fail(new Error('Expected one native request.')); return; }
        cleanup();
        try { resolve(JSON.parse(buffer.subarray(4).toString('utf8'))); }
        catch { reject(new Error('Invalid native request JSON.')); }
      }
    };
    input.on('data', onData);
    input.once('end', onEnd);
    input.once('close', onEnd);
    input.once('error', onError);
  });
}

async function writeFrame(output, message) {
  await new Promise((resolve, reject) => output.write(encodeFrame(message), error => error ? reject(error) : resolve()));
}

export async function runNativeHost({ client, input = process.stdin, output = process.stdout, origin, allowedOrigin }) {
  if (origin !== allowedOrigin || !allowedOrigin?.startsWith('chrome-extension://')) throw new Error('Extension origin is not allowed.');
  const controller = new AbortController();
  const onDisconnect = () => controller.abort();
  input.once('end', onDisconnect);
  input.once('close', onDisconnect);
  try {
    const message = await readFrame(input);
    let result;
    try {
      if (!message || typeof message !== 'object') throw new Error('Invalid native request.');
      if (message.type === 'health' || message.type === 'models') {
        const models = (await client.listModels()).map(model => model.id).filter(id => typeof id === 'string');
        result = message.type === 'health' ? { ok: true, models: models.length } : { ok: true, models };
      } else if (message.type === 'summarize') {
        validateSummaryInput(message);
        result = { ok: true, summary: await summarizeWithCopilot(client, message, controller.signal) };
      } else {
        throw new Error('Unknown native request.');
      }
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : 'Copilot request failed.' };
    }
    if (!controller.signal.aborted) await writeFrame(output, result);
  } finally {
    input.off('end', onDisconnect);
    input.off('close', onDisconnect);
  }
}

async function main() {
  const origin = process.argv[2];
  const allowedOrigin = process.env.GFM_FOLD_EXTENSION_ORIGIN;
  if (origin !== allowedOrigin || !allowedOrigin?.startsWith('chrome-extension://')) throw new Error('Extension origin is not allowed.');
  let client;
  try { client = await createCopilotClient(); }
  catch (error) {
    await writeFrame(process.stdout, { ok: false, error: `Copilot helper could not start. Check Node and Copilot sign-in, then rerun setup. ${error instanceof Error ? error.message : ''}`.trim() });
    return;
  }
  try { await runNativeHost({ client, origin, allowedOrigin }); }
  finally { await client.stop().catch(() => {}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
