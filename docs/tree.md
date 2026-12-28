# germany-parliament-mcp-server - Directory Structure

Generated on: 2026-12-28 14:33:41

```text
germany-parliament-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   ├── 0.4.x/
│   └── template.md
├── docs/
│   └── design.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── germany-parliament-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── dip-records/
│   │   ├── activity.ts
│   │   ├── citation.ts
│   │   ├── document.ts
│   │   ├── person.ts
│   │   ├── position.ts
│   │   ├── proceeding.ts
│   │   └── record-fields.ts
│   ├── mcp-server/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── get-document.tool.ts
│   │       │   ├── get-proceeding.tool.ts
│   │       │   ├── list-reference.tool.ts
│   │       │   ├── search-activities.tool.ts
│   │       │   ├── search-documents.tool.ts
│   │       │   ├── search-persons.tool.ts
│   │       │   ├── search-proceedings.tool.ts
│   │       │   └── search-steps.tool.ts
│   │       ├── document-reference.ts
│   │       ├── document-text-window.ts
│   │       ├── empty-search-guidance.ts
│   │       └── lookup-fields.ts
│   ├── reference/
│   │   ├── bundestag-terms.ts
│   │   ├── dip-guide.ts
│   │   └── dip-vocabularies.ts
│   ├── services/
│   │   ├── dip/
│   │   │   ├── dip-challenge.ts
│   │   │   ├── dip-client.ts
│   │   │   ├── dip-contract.ts
│   │   │   ├── dip-query.ts
│   │   │   ├── dip-service.ts
│   │   │   └── person-phrases.ts
│   │   ├── pdf/
│   │   │   ├── pdf-parser-worker.ts
│   │   │   ├── protocol-page-layout.ts
│   │   │   └── read-printed-pages.ts
│   │   ├── xml/
│   │   │   └── read-speech.ts
│   │   └── read-response-bytes.ts
│   └── index.ts
├── tests/
│   ├── helpers/
│   │   ├── bt-paper.ts
│   │   ├── dip.ts
│   │   └── synthetic-pdf.ts
│   ├── integration/
│   │   └── pdf-worker-packaging.test.ts
│   ├── services/
│   │   ├── dip-challenge.test.ts
│   │   ├── dip-query.test.ts
│   │   ├── dip-service.test.ts
│   │   ├── pdf-pages.test.ts
│   │   ├── pdf-worker.test.ts
│   │   └── read-speech.test.ts
│   └── tools/
│       ├── dip-research.test.ts
│       ├── document-selectors.test.ts
│       ├── list-reference.test.ts
│       ├── read-documents.test.ts
│       ├── read-paper-title-page.test.ts
│       ├── read-proceedings.test.ts
│       ├── read-speech.test.ts
│       ├── search-guidance.test.ts
│       ├── search-steps.test.ts
│       └── search.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
