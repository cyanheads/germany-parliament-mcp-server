/** src/config/server-config.ts — DIP credential validation at startup. */

import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

const configSchema = z.object({
  apiKey: z
    .string()
    .trim()
    .regex(/^[!-~]+$/, 'Provide a current DIP API key'),
});

/** Read the DIP credential from the environment. */
export function getServerConfig() {
  return parseEnvConfig(configSchema, { apiKey: 'BUNDESTAG_API_KEY' });
}
