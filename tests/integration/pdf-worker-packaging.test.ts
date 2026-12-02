/** Exercises packaged JavaScript PDF extraction in both supported runtimes. */

import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, delimiter, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { syntheticPdf } from '../helpers/synthetic-pdf.js';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));

it('includes a compiled parser and reads an exact page under Node and Bun', async () => {
  const cache = join(root, '.cache');
  await mkdir(cache, { recursive: true });
  const build = await mkdtemp(join(cache, 'pdf-package-'));
  try {
    await run(
      join(root, 'node_modules/.bin/tsc'),
      ['-p', 'tsconfig.build.json', '--outDir', build, '--incremental', 'false'],
      { cwd: root },
    );
    await access(join(build, 'services/pdf/pdf-parser-worker.js'));
    const input = Buffer.from(
      syntheticPdf([['Cover'], ['Verbatim 🗳 text']], { destinations: { 'P.27001': 1 } }),
    ).toString('base64');
    const entry = pathToFileURL(join(build, 'services/pdf/read-printed-pages.js')).href;
    const script = `
      const [entry, input, runtime] = process.argv.slice(-3);
      if ((process.versions.bun ? 'bun' : 'node') !== runtime) throw new Error('Wrong runtime');
      const { readPrintedPages } = await import(entry);
      globalThis.fetch = async () => new Response(Buffer.from(input, 'base64'));
      const result = await readPrintedPages(
        'https://dserver.bundestag.de/btp/20/20208.pdf', 27001, 27001, new AbortController().signal,
      );
      process.stdout.write(JSON.stringify(result));
    `;
    // bun run can prepend a node alias that launches Bun.
    const path = process.env.PATH?.split(delimiter)
      .filter((entry) => !basename(entry).startsWith('bun-node-'))
      .join(delimiter);
    const outputs = await Promise.allSettled(
      ['node', 'bun'].map((runtime) =>
        run(runtime, ['--input-type=module', '--eval', script, '--', entry, input, runtime], {
          cwd: root,
          env: { ...process.env, PATH: path },
        }),
      ),
    );
    for (const output of outputs) {
      if (output.status === 'rejected') throw output.reason;
      expect(output.value.stderr).toBe('');
      expect(JSON.parse(output.value.stdout)).toEqual({
        status: 'available',
        pages: [{ printedPage: 27001, physicalPage: 2, text: 'Verbatim 🗳 text' }],
      });
    }
  } finally {
    await rm(build, { recursive: true, force: true });
  }
});
