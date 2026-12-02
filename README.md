<div align="center">
  <h1>@cyanheads/germany-parliament-mcp-server</h1>
  <p><b>Track German parliamentary proceedings, read printed papers and plenary protocols, and find parliamentary activities and persons via MCP. STDIO or Streamable HTTP.</b></p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.1.0-blue.svg?style=flat-square)](./package.json) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![npm](https://img.shields.io/npm/v/@cyanheads/germany-parliament-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/germany-parliament-mcp-server)

</div>

The development scaffold currently exposes the framework's echo examples. Bundestag DIP integration is pending.

## Development

```sh
bun install
bun run devcheck
bun run build
bun run start:stdio
```

Use `bun run start:http` to serve Streamable HTTP at `http://127.0.0.1:3010/mcp`. See [`.env.example`](./.env.example) for settings, including `BUNDESTAG_API_KEY` for the DIP API.

The npm package is configured to launch over stdio with `npx -y @cyanheads/germany-parliament-mcp-server` once published.
