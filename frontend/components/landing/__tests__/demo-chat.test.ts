/** @jest-environment jsdom */
import { TextDecoder, TextEncoder } from 'node:util';
import { getDemoSession, sendDemoMessage } from '../../../lib/demo-chat';

const originalFetch = globalThis.fetch;
const originalDecoder = globalThis.TextDecoder;

function respondWith(chunks: Uint8Array[]) {
  const pending = [...chunks];
  const releaseLock = jest.fn();
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    body: {
      getReader: () => ({
        read: async () => pending.length
          ? { value: pending.shift(), done: false }
          : { value: undefined, done: true },
        releaseLock,
      }),
    },
  });
  return releaseLock;
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, writable: true, value: TextDecoder });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, writable: true, value: originalDecoder });
});

it('decodes fragmented Arabic text and handles a terminal event without a newline', async () => {
  const text = 'data: {"type":"token","content":"مرحبا"}\n\ndata: {"type":"done","message_count":1}';
  const bytes = new TextEncoder().encode(text);
  const split = bytes.indexOf(0xd9) + 1;
  const releaseLock = respondWith([bytes.slice(0, split), bytes.slice(split)]);
  const token = jest.fn(), done = jest.fn(), error = jest.fn();
  await sendDemoMessage('fixture', token, done, error);
  expect(token.mock.calls).toEqual([['مرحبا']]);
  expect(done.mock.calls).toEqual([[1]]);
  expect(error).not.toHaveBeenCalled();
  expect(getDemoSession().messageCount).toBe(1);
  expect(releaseLock).toHaveBeenCalledTimes(1);
});

it('reports a disconnected response instead of leaving the form waiting', async () => {
  const releaseLock = respondWith([new TextEncoder().encode('data: {"type":"token","content":"Partial"}\n\n')]);
  const token = jest.fn(), done = jest.fn(), error = jest.fn();
  await sendDemoMessage('fixture', token, done, error);
  expect(token.mock.calls).toEqual([['Partial']]);
  expect(done).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0][0]).toBeInstanceOf(Error);
  expect(getDemoSession().messageCount).toBe(0);
  expect(releaseLock).toHaveBeenCalledTimes(1);
});
