import { describe, expect, it, vi } from 'vitest';

const observed = vi.hoisted(() => ({ options: undefined as unknown, started: false }));
vi.mock('@microsoft/copilot-sdk', () => ({
  CopilotClient: class {
    constructor(options: unknown) { observed.options = options; }
    async start() { observed.started = true; }
  },
  RuntimeConnection: { forDefault: (options: unknown) => ({ kind: 'default', ...options as object }) },
}));
// @ts-expect-error The bridge is intentionally plain Node ESM.
import { createCopilotClient } from '../bridge/copilot.mjs';

describe('Copilot authentication', () => {
  it('keeps macOS CLI credentials available to the SDK', async () => {
    await createCopilotClient();
    expect(observed.started).toBe(true);
    expect(observed.options).toMatchObject({ mode: 'coding-agent', github: { useLoggedInUser: true }, runtime: { kind: 'default' } });
  });
});
