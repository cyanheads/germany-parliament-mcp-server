/** src/services/dip/dip-challenge.ts — process-wide clearance for DIP's Enodia bot challenge from a FlareSolverr-compatible solver. */

import { Buffer } from 'node:buffer';
import { z } from '@cyanheads/mcp-ts-core';
import {
  JsonRpcErrorCode as Code,
  McpError,
  requestCancelled,
} from '@cyanheads/mcp-ts-core/errors';
import { withRetry } from '@cyanheads/mcp-ts-core/utils';
import { readResponseBytes } from '../read-response-bytes.js';
import { dipError } from './dip-contract.js';

/** One solve, retries included, fits the 24 s tool deadline beside the challenged request and its retry (5 s each). */
const solveBudgetMs = 13_000;
/** Stop sending a clearance this long before it expires, so it never lapses mid-request. */
const expiryMarginMs = 60_000;
const maxAnswerBytes = 4 * 1024 * 1024;
/** RFC 6265 cookie-octets: a value that cannot change the `Cookie` header it is sent in. */
const cookieOctets = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]+$/;

/** The `enodia` cookie and the User-Agent DIP issued it to. */
export interface Clearance {
  readonly cookie: string;
  /** Epoch milliseconds the cookie expires at; absent when neither the solver nor the cookie states it. */
  readonly expiresAtMs?: number;
  readonly userAgent: string;
}

interface Solve {
  readonly controller: AbortController;
  readonly promise: Promise<Clearance>;
  waiters: number;
}

type SolverAnswer =
  | { kind: 'cleared'; clearance: Clearance }
  | { kind: 'failed'; failure: string; retry: boolean };

const answerSchema = z.object({
  status: z.string(),
  solution: z
    .object({
      userAgent: z.string().regex(/^[\x20-\x7e]+$/),
      cookies: z.array(z.looseObject({ name: z.string(), value: z.string() })),
    })
    .optional(),
});
const payloadSchema = z.object({ exp: z.number() });

let clearance: Clearance | undefined;
let solving: Solve | undefined;

/** Whether a DIP response redirects to the Enodia challenge on DIP's own origin. */
export function isChallengeRedirect(response: Response, requestUrl: URL): boolean {
  const location = response.headers.get('location');
  if (response.status < 300 || response.status > 399 || location === null) return false;
  const target = URL.parse(location, requestUrl);
  return target?.origin === requestUrl.origin && target.pathname.startsWith('/.enodia/');
}

/** The process-wide clearance to send with a DIP request, while it is fresh. */
export function currentClearance(): Clearance | undefined {
  const expiresAtMs = clearance?.expiresAtMs;
  return expiresAtMs !== undefined && Date.now() >= expiresAtMs - expiryMarginMs
    ? undefined
    : clearance;
}

/**
 * Clearance for a request DIP challenged while it carried `rejected`: a fresher one another request
 * already obtained, else the result of the single in-flight solve every challenged request shares.
 * Throws `dip_challenged` when the solver yields no clearance within its budget.
 */
export async function obtainClearance(
  solverUrl: string,
  challengedUrl: URL,
  rejected: Clearance | undefined,
  signal: AbortSignal,
): Promise<Clearance> {
  // Checked before a solve can start: an aborted caller would never register as its waiter.
  signal.throwIfAborted();
  if (rejected !== undefined && clearance === rejected) clearance = undefined;
  const fresh = currentClearance();
  if (fresh) return fresh;
  solving ??= startSolve(new URL(solverUrl), challengedUrl);
  return await awaitSolve(solving, signal);
}

/** Drop the clearance and cancel a running solve at server shutdown, as the request queue cancels its waiters. */
export function disposeClearance(): void {
  solving?.controller.abort(requestCancelled('The DIP challenge solve was cancelled at shutdown.'));
  solving = undefined;
  clearance = undefined;
}

function startSolve(endpoint: URL, challengedUrl: URL): Solve {
  const controller = new AbortController();
  const solve: Solve = {
    controller,
    waiters: 0,
    promise: solveChallenge(endpoint, challengedUrl, controller.signal)
      .then((cleared) => {
        if (solving === solve) clearance = cleared;
        return cleared;
      })
      .finally(() => {
        if (solving === solve) solving = undefined;
      }),
  };
  return solve;
}

/** Wait on a shared solve under the caller's signal; the last waiter to abort cancels the solve. */
async function awaitSolve(solve: Solve, signal: AbortSignal): Promise<Clearance> {
  const left = Promise.withResolvers<never>();
  const leave = () => left.reject(signal.reason);
  signal.addEventListener('abort', leave, { once: true });
  solve.waiters++;
  try {
    return await Promise.race([solve.promise, left.promise]);
  } finally {
    signal.removeEventListener('abort', leave);
    if (--solve.waiters === 0 && signal.aborted) {
      solve.controller.abort(signal.reason);
      if (solving === solve) solving = undefined;
    }
  }
}

/** Ask the solver for the challenged URL until an answer carries the `enodia` cookie, within the solve budget. */
async function solveChallenge(
  endpoint: URL,
  challengedUrl: URL,
  signal: AbortSignal,
): Promise<Clearance> {
  let failure = 'did not answer in time';
  try {
    return await withRetry(
      async ({ signal: attemptSignal, remainingMs }) => {
        const answer = await askSolver(endpoint, challengedUrl, remainingMs, attemptSignal);
        if (answer.kind === 'cleared') return answer.clearance;
        failure = answer.failure;
        throw new McpError(Code.ServiceUnavailable, `The challenge solver ${failure}.`, {
          retryable: answer.retry,
        });
      },
      {
        signal,
        deadlineMs: solveBudgetMs,
        maxRetries: 5,
        baseDelayMs: 250,
        maxDelayMs: 1_000,
        operation: 'DIP challenge solve',
        isTransient: (error) => error instanceof McpError && error.data?.retryable === true,
      },
    );
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof McpError)) throw error;
    throw dipError(
      'dip_challenged',
      `DIP answered with its bot challenge, and the challenge solver ${failure}.`,
    );
  }
}

async function askSolver(
  endpoint: URL,
  challengedUrl: URL,
  remainingMs: number,
  signal: AbortSignal,
): Promise<SolverAnswer> {
  const unreachable = { kind: 'failed', failure: 'could not be reached', retry: true } as const;
  const unexpected = {
    kind: 'failed',
    failure: 'returned an unexpected answer',
    retry: false,
  } as const;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // DIP takes the key only in the Authorization header, so the challenged URL carries no credential.
      body: JSON.stringify({
        cmd: 'request.get',
        url: challengedUrl.href,
        maxTimeout: Math.max(1_000, Math.floor(remainingMs) - 1_000),
      }),
      redirect: 'manual',
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return unreachable;
  }
  if (!response.ok) {
    await response.body?.cancel();
    return {
      kind: 'failed',
      failure: `answered HTTP ${response.status}`,
      retry: [408, 429, 500, 502, 503, 504].includes(response.status),
    };
  }
  const oversized = new Error('The challenge solver answer exceeded its byte limit.');
  let value: unknown;
  try {
    const bytes = await readResponseBytes(response, maxAnswerBytes, () => oversized);
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    if (signal.aborted) throw error;
    return error === oversized || error instanceof SyntaxError ? unexpected : unreachable;
  }
  const parsed = answerSchema.safeParse(value);
  if (!parsed.success) return unexpected;
  const { status, solution } = parsed.data;
  if (status !== 'ok') return { kind: 'failed', failure: 'reported an error', retry: true };
  if (!solution) return unexpected;
  // About one solve in three answers "ok" with the verification page and no cookie; a new solve clears it.
  const cookie = solution.cookies.find(
    ({ name, value }) => name === 'enodia' && cookieOctets.test(value),
  );
  if (!cookie) return { kind: 'failed', failure: 'returned no clearance cookie', retry: true };
  const expiresAtMs = expiryMs(cookie);
  return {
    kind: 'cleared',
    clearance: {
      cookie: cookie.value,
      userAgent: solution.userAgent,
      ...(expiresAtMs !== undefined && { expiresAtMs }),
    },
  };
}

/** The earliest expiry the solver's cookie record or the cookie's own payload states. */
function expiryMs(cookie: { value: string; expiry?: unknown; expires?: unknown }) {
  const seconds = [cookie.expiry, cookie.expires, payloadExpiry(cookie.value)].filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0,
  );
  return seconds.length > 0 ? Math.min(...seconds) * 1_000 : undefined;
}

/**
 * `exp` (epoch seconds) from the cookie's first dot-separated segment, base64url JSON. DIP does not
 * document the format, so a value it cannot be read from leaves the clearance in use until DIP challenges again.
 */
function payloadExpiry(value: string): number | undefined {
  const [segment = ''] = value.split('.');
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    return;
  }
  const parsed = payloadSchema.safeParse(payload);
  return parsed.success ? parsed.data.exp : undefined;
}
