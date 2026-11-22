import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
// @ts-expect-error The native host is intentionally plain Node ESM.
import { encodeFrame, readFrame, runNativeHost } from '../bridge/native-host.mjs';

const origin = 'chrome-extension://baceblclnkaoahccecfaehagbjmnhenc/';

function fixture(options: { fail?: boolean; wait?: boolean } = {}) {
  const calls: unknown[] = [];
  let rejectWait: (error: Error) => void = () => {};
  let entered: () => void = () => {};
  const started = new Promise<void>(resolve => { entered = resolve; });
  const client = {
    listModels: async () => [{ id: 'test-model' }],
    createSession: async (config: unknown) => {
      calls.push(config);
      return {
        sessionId: 'session-1',
        sendAndWait: async (request: unknown) => {
          calls.push(request);
          entered();
          if (options.fail) throw new Error('Provider failed.');
          if (options.wait) return new Promise((_resolve, reject) => { rejectWait = reject; });
          return { data: { content: 'A short summary.' } };
        },
        abort: async () => { calls.push('abort'); rejectWait(new Error('Cancelled.')); },
        disconnect: async () => { calls.push('disconnect'); },
      };
    },
    deleteSession: async (id: string) => { calls.push(['delete', id]); },
  };
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on('data', chunk => chunks.push(chunk));
  const run = () => runNativeHost({ client, input, output, origin, allowedOrigin: origin });
  const response = () => JSON.parse(Buffer.concat(chunks).subarray(4).toString('utf8'));
  return { input, output, calls, run, response, started, chunks };
}

describe('native Copilot host', () => {
  it('reads split native frames and lists models', async () => {
    const item = fixture();
    const running = item.run();
    const frame = encodeFrame({ type: 'models' });
    item.input.write(frame.subarray(0, 3));
    item.input.write(frame.subarray(3));
    await running;
    expect(item.response()).toEqual({ ok: true, models: ['test-model'] });
    expect(Buffer.concat(item.chunks).readUInt32LE(0)).toBe(Buffer.concat(item.chunks).length - 4);
  });

  it('validates the caller and input before using Copilot', async () => {
    const item = fixture();
    await expect(runNativeHost({ client: {}, input: item.input, output: item.output, origin: 'chrome-extension://other/', allowedOrigin: origin })).rejects.toThrow('origin');
    const running = item.run();
    item.input.write(encodeFrame({ type: 'summarize', text: '' }));
    await running;
    expect(item.response()).toMatchObject({ ok: false, error: expect.stringContaining('Provide text') });
    expect(item.calls).toHaveLength(0);
  });

  it('runs a tool-free short-lived summary and reports provider errors', async () => {
    const success = fixture();
    const running = success.run();
    success.input.write(encodeFrame({ type: 'summarize', text: '# Topic\n\nprose', model: 'test-model' }));
    await running;
    expect(success.response()).toEqual({ ok: true, summary: 'A short summary.' });
    expect(success.calls[0]).toMatchObject({ model: 'test-model', tools: { availableTools: [] } });
    expect(success.calls[1]).toMatchObject({ prompt: expect.stringContaining('What is this section doing?') });
    expect(success.calls.slice(2)).toEqual(['disconnect', ['delete', 'session-1']]);

    const failure = fixture({ fail: true });
    const failing = failure.run();
    failure.input.write(encodeFrame({ type: 'summarize', text: '# Topic\n\nprose' }));
    await failing;
    expect(failure.response()).toEqual({ ok: false, error: 'Provider failed.' });
    expect(failure.calls.slice(2)).toEqual(['disconnect', ['delete', 'session-1']]);
  });

  it('aborts a Copilot session when Chrome disconnects', async () => {
    const item = fixture({ wait: true });
    const running = item.run();
    item.input.write(encodeFrame({ type: 'summarize', text: '# Topic\n\nprose' }));
    await item.started;
    item.input.destroy();
    await running;
    expect(item.calls).toContain('abort');
    expect(item.chunks).toHaveLength(0);
    expect(item.calls.slice(-2)).toEqual(['disconnect', ['delete', 'session-1']]);
  });

  it('rejects oversized and incomplete frames', async () => {
    const oversized = new PassThrough();
    const pending = readFrame(oversized);
    const header = Buffer.alloc(4);
    header.writeUInt32LE(512_001);
    oversized.write(header);
    await expect(pending).rejects.toThrow('too large');

    const incomplete = new PassThrough();
    const waiting = readFrame(incomplete);
    incomplete.end(Buffer.from([12, 0, 0, 0, 123]));
    await expect(waiting).rejects.toThrow('before a complete message');
  });
});
