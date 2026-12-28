/** src/config/server-config.ts — DIP credential and challenge-solver validation at startup. */

import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

/** Only the optional text fields that accept blank form values may drop them. */
export const toolInput = { blankAsUnset: false } as const;

const configSchema = z.object({
  apiKey: z
    .string()
    .trim()
    .regex(/^[!-~]+$/, 'Provide a current DIP API key'),
  // `z.httpUrl()` refuses single-label hosts such as a solver container named `byparr`.
  challengeSolverUrl: z.url({ protocol: /^https?$/ }).optional(),
});

export type ServerConfig = z.infer<typeof configSchema>;

/** Read the DIP credential and the optional FlareSolverr-compatible challenge solver from the environment. */
export function getServerConfig(): ServerConfig {
  return parseEnvConfig(configSchema, {
    apiKey: 'BUNDESTAG_API_KEY',
    challengeSolverUrl: 'BUNDESTAG_CHALLENGE_SOLVER_URL',
  });
}
