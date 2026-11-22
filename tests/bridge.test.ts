import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error The bridge is intentionally plain Node ESM.
import { createBridgeServer } from '../bridge/server.mjs';

const servers: Array<ReturnType<typeof createBridgeServer>> = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve())))); });

async function fixture({ fail = false } = {}) {
  const calls: unknown[] = [];
  const client = {
    listModels: async () => [{ id: 'test-model' }],
    createSession: async (config: unknown) => {
      calls.push(config);
      return {
        sessionId: 'session-1',
        sendAndWait: async (options: unknown) => {
          calls.push(options);
          if (fail) throw new Error('Copilot provider failed.');
          return { data: { content: 'A short summary.' } };
        },
        abort: async () => {},
        disconnect: async () => { calls.push('disconnect'); },
      };
    },
    deleteSession: async (id: string) => { calls.push(['delete', id]); },
  };
  const server = createBridgeServer({ client, token: 'test-token' });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test address');
  return { url: `http://127.0.0.1:${address.port}`, calls };
}

describe('local bridge', () => {
  it('requires its token and validates content', async () => {
    const { url, calls } = await fixture();
    expect((await fetch(`${url}/models`)).status).toBe(401);
    const headers = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' };
    expect(await (await fetch(`${url}/models`, { headers })).json()).toEqual({ models: ['test-model'] });
    expect((await fetch(`${url}/summarize`, { method: 'POST', headers, body: JSON.stringify({ text: '' }) })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('uses a tool-free short-lived session and returns the summary', async () => {
    const { url, calls } = await fixture();
    const response = await fetch(`${url}/summarize`, {
      method: 'POST', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '# Topic\n\nprose', model: 'test-model' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ summary: 'A short summary.' });
    expect(calls[0]).toMatchObject({
      model: 'test-model',
      tools: { availableTools: [], manageScheduleEnabled: false },
      skills: { enabled: false },
      instructions: { skipCustomInstructions: true },
      hooks: { enableRepositoryHooks: false },
      git: { enableHostGitOperations: false },
      state: { infiniteSessions: { enabled: false }, enableCrossSessionStore: false, memory: { enabled: false } },
      systemMessage: { mode: 'customize', sections: { environment_context: { action: 'remove' } } },
    });
    expect(calls[1]).toMatchObject({ prompt: expect.stringContaining('What is this section doing?') });
    expect(calls[0]).toMatchObject({ systemMessage: { content: expect.stringContaining('fewer than 500 words') } });
    expect(calls.slice(2)).toEqual(['disconnect', ['delete', 'session-1']]);
  });

  it('reports provider errors and still discards the session', async () => {
    const { url, calls } = await fixture({ fail: true });
    const response = await fetch(`${url}/summarize`, {
      method: 'POST', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '# Topic\n\nprose' }),
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'Copilot provider failed.' });
    expect(calls.slice(2)).toEqual(['disconnect', ['delete', 'session-1']]);
  });
});
