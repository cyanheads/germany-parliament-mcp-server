/** tests/services/dip-challenge.test.ts — clearing DIP's Enodia bot challenge through a FlareSolverr-compatible solver. */

import { Buffer } from 'node:buffer';
import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode as Code, type McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { expect, it, vi } from 'vitest';
import { disposeDipService, getDipService } from '@/services/dip/dip-service.js';
import { useDip } from '../helpers/dip.js';

const solverUrl = 'http://byparr:8191/v1';
const userAgent = 'Mozilla/5.0 (X11; Linux x86_64) Fixture/1.0';
const fetchMock = useDip({ challengeSolverUrl: solverUrl });
const record = z.object({ id: z.string(), titel: z.string() });

/** An `enodia` cookie value whose first segment carries `exp` in epoch seconds, as DIP issues it. */
function enodiaCookie(label: string, expSeconds = Math.floor(Date.now() / 1_000) + 30 * 60) {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds, sub: label })).toString(
    'base64url',
  );
  return `${payload}.signature-${label}`;
}

/** A FlareSolverr answer; without a cookie it carries only the Enodia verification page. */
function solution(cookie?: { value: string; expiry?: number }) {
  return Response.json({
    status: 'ok',
    message: 'Success',
    solution: {
      url: 'https://search.dip.bundestag.de/api/v1/vorgang/11',
      status: 200,
      cookies: [
        { name: 'unrelated', value: 'other', domain: 'search.dip.bundestag.de', path: '/' },
        ...(cookie
          ? [{ name: 'enodia', domain: 'search.dip.bundestag.de', path: '/', ...cookie }]
          : []),
      ],
      userAgent,
      response: cookie ? '<html><pre>{"code":401}</pre></html>' : '<html>Enodia</html>',
    },
  });
}

/** Answer after `ms`, or reject when the request's signal aborts first. */
function answerAfter(ms: number, answer: () => Response, signal: AbortSignal | null | undefined) {
  return new Promise<Response>((resolve, reject) => {
    const timer = setTimeout(() => resolve(answer()), ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** DIP answers JSON only to an accepted cookie sent with the solver's User-Agent, else its challenge. */
function serve(accepted: Set<string>, solve: (init: RequestInit) => Response | Promise<Response>) {
  fetchMock.mockImplementation(async (url, init = {}) => {
    if (url.href === solverUrl) return solve(init);
    const headers = new Headers(init.headers);
    const cookie = headers.get('cookie')?.replace(/^enodia=/, '');
    if (cookie !== undefined && accepted.has(cookie) && headers.get('user-agent') === userAgent) {
      return Response.json({ id: url.pathname.split('/').at(-1), titel: 'Antrag' });
    }
    return new Response(null, {
      status: 303,
      headers: {
        location: `https://search.dip.bundestag.de/.enodia/challenge?redirect=${encodeURIComponent(url.pathname)}`,
      },
    });
  });
}

const solverCalls = () => fetchMock.mock.calls.filter(([url]) => url.href === solverUrl);
const dipCalls = () => fetchMock.mock.calls.filter(([url]) => url.href !== solverUrl);
const sentCookie = (init: RequestInit | undefined) => new Headers(init?.headers).get('cookie');
const read = (id: string) => getDipService().get('vorgang', id, record, createMockContext());

it('solves a challenge, retries with the clearance, and reuses it for later requests', async () => {
  const cookie = enodiaCookie('first');
  serve(new Set([cookie]), () => solution({ value: cookie }));
  await expect(read('11')).resolves.toEqual({ id: '11', titel: 'Antrag' });
  await expect(read('12')).resolves.toEqual({ id: '12', titel: 'Antrag' });

  expect(solverCalls()).toHaveLength(1);
  const [, solverRequest] = solverCalls()[0] ?? [];
  expect(solverRequest?.method).toBe('POST');
  expect(solverRequest?.redirect).toBe('manual');
  expect(JSON.parse(String(solverRequest?.body))).toEqual({
    cmd: 'request.get',
    url: 'https://search.dip.bundestag.de/api/v1/vorgang/11',
    maxTimeout: expect.any(Number),
  });
  const [challenged, retried, reused] = dipCalls().map(([, init]) => init);
  expect(dipCalls()).toHaveLength(3);
  expect(sentCookie(challenged)).toBeNull();
  for (const init of [retried, reused]) {
    expect(init?.redirect).toBe('manual');
    expect(init?.headers).toMatchObject({
      Authorization: 'ApiKey fixture-key',
      Accept: 'application/json',
      Cookie: `enodia=${cookie}`,
      'User-Agent': userAgent,
    });
  }
});

it('never sends the API key to the solver', async () => {
  const cookie = enodiaCookie('keyless');
  serve(new Set([cookie]), () => solution({ value: cookie }));
  await read('11');
  const sent = solverCalls().map(([url, init]) =>
    JSON.stringify({
      url: url.href,
      method: init?.method,
      headers: init?.headers,
      body: init?.body,
    }),
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toContain('fixture-key');
  expect(sent[0]).not.toMatch(/authorization|apikey/i);
});

it('shares one in-flight solve among concurrent challenged requests', async () => {
  const cookie = enodiaCookie('shared');
  const release = Promise.withResolvers<void>();
  serve(new Set([cookie]), async () => {
    await release.promise;
    return solution({ value: cookie });
  });
  const ids = ['21', '22', '23', '24', '25'];
  const reads = ids.map(read);
  await vi.waitFor(() => {
    expect(dipCalls()).toHaveLength(ids.length);
    expect(solverCalls()).toHaveLength(1);
  });
  release.resolve();
  expect((await Promise.all(reads)).map((value) => value?.id)).toEqual(ids);
  expect(solverCalls()).toHaveLength(1);
  expect(dipCalls()).toHaveLength(ids.length * 2);
});

it('keeps a shared solve for remaining callers and cancels it when the last one aborts', async () => {
  const solverSignals: AbortSignal[] = [];
  serve(new Set(), (init) => {
    if (init.signal) solverSignals.push(init.signal);
    return answerAfter(60_000, () => solution(), init.signal);
  });
  const [first, second] = [new AbortController(), new AbortController()];
  const reads = [first, second].map(({ signal }) =>
    getDipService().get('vorgang', '11', record, createMockContext({ signal })),
  );
  await vi.waitFor(() => {
    expect(dipCalls()).toHaveLength(2);
    expect(solverSignals).toHaveLength(1);
  });
  first.abort();
  await expect(reads[0]).rejects.toThrow();
  expect(solverSignals[0]?.aborted).toBe(false);
  second.abort();
  await expect(reads[1]).rejects.toThrow();
  expect(solverSignals[0]?.aborted).toBe(true);
  expect(solverCalls()).toHaveLength(1);
});

it('cancels a running solve at shutdown and fails its waiting read as cancelled', async () => {
  const solverSignals: AbortSignal[] = [];
  serve(new Set(), (init) => {
    if (init.signal) solverSignals.push(init.signal);
    return answerAfter(60_000, () => solution(), init.signal);
  });
  const pending = read('11');
  await vi.waitFor(() => expect(solverSignals).toHaveLength(1));
  disposeDipService();
  await expect(pending).rejects.toMatchObject({ code: Code.RequestCancelled });
  expect(solverSignals[0]?.aborted).toBe(true);
  expect(dipCalls()).toHaveLength(1);
});

it('asks the solver again when an answer lacks the clearance cookie', async () => {
  vi.useFakeTimers();
  const cookie = enodiaCookie('second-try');
  const answers = [solution(), solution({ value: cookie })];
  serve(new Set([cookie]), () => answers.shift() ?? expect.unreachable('A third solve ran.'));
  const pending = read('11');
  await vi.runAllTimersAsync();
  await expect(pending).resolves.toEqual({ id: '11', titel: 'Antrag' });
  expect(solverCalls()).toHaveLength(2);
});

it('fails with the challenge error inside the tool deadline when no answer carries the cookie', async () => {
  vi.useFakeTimers();
  serve(new Set(), (init) => answerAfter(4_000, () => solution(), init.signal));
  const started = Date.now();
  const settled = read('11').then(
    () => expect.unreachable('The challenged read resolved.'),
    (error: unknown) => ({ error, elapsedMs: Date.now() - started }),
  );
  await vi.runAllTimersAsync();
  const { error, elapsedMs } = await settled;
  expect(error).toMatchObject({
    code: Code.ServiceUnavailable,
    message: expect.stringContaining('bot challenge'),
    data: { reason: 'dip_challenged' },
  });
  expect(elapsedMs).toBeLessThan(24_000);
  expect(solverCalls().length).toBeGreaterThan(1);
  expect(dipCalls()).toHaveLength(1);
});

it('fails instead of solving again when DIP challenges a freshly solved clearance', async () => {
  const cookie = enodiaCookie('refused');
  serve(new Set(), () => solution({ value: cookie }));
  const error = await read('11').then(
    () => expect.unreachable('The challenged read resolved.'),
    (reason: unknown) => reason,
  );
  expect(error).toMatchObject({
    code: Code.ServiceUnavailable,
    data: { reason: 'dip_challenged', status: 303 },
  });
  const { message, data } = error as McpError;
  expect(JSON.stringify({ message, data })).not.toContain(cookie);
  expect(solverCalls()).toHaveLength(1);
  expect(dipCalls()).toHaveLength(2);
});

it('solves again when DIP challenges a clearance it accepted before', async () => {
  const [first, second] = [enodiaCookie('first'), enodiaCookie('second')];
  const accepted = new Set([first]);
  const answers = [first, second];
  serve(accepted, () =>
    solution({ value: answers.shift() ?? expect.unreachable('A third solve ran.') }),
  );
  await expect(read('11')).resolves.toMatchObject({ id: '11' });
  accepted.delete(first);
  accepted.add(second);
  await expect(read('12')).resolves.toMatchObject({ id: '12' });
  expect(solverCalls()).toHaveLength(2);
  expect(dipCalls().map(([, init]) => sentCookie(init))).toEqual([
    null,
    `enodia=${first}`,
    `enodia=${first}`,
    `enodia=${second}`,
  ]);
});

it.each([
  ['the cookie payload', (exp: number) => ({ value: enodiaCookie('payload', exp) })],
  [
    "the solver's cookie field",
    (exp: number) => ({ value: enodiaCookie('field', exp + 7_200), expiry: exp }),
  ],
] as const)('solves again once the clearance expires per %s', async (_source, cookieFor) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const expSeconds = Math.floor(Date.now() / 1_000) + 30 * 60;
  const [first, second] = [cookieFor(expSeconds), cookieFor(expSeconds + 30 * 60)];
  const answers = [first, second];
  serve(new Set([first.value, second.value]), () =>
    solution(answers.shift() ?? expect.unreachable('A third solve ran.')),
  );
  await read('11');
  vi.setSystemTime(Date.now() + 20 * 60_000);
  await read('12');
  expect(solverCalls()).toHaveLength(1);
  vi.setSystemTime(expSeconds * 1_000);
  await read('13');
  expect(solverCalls()).toHaveLength(2);
  expect(dipCalls().map(([, init]) => sentCookie(init))).toEqual([
    null,
    `enodia=${first.value}`,
    `enodia=${first.value}`,
    null,
    `enodia=${second.value}`,
  ]);
});
