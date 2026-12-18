# Changelog

## v3.0.1 — префикс логов `[test:server]`

Скрипт проектов `preview:test` переименован в `test:server` (claims.pushka.biz, 18.12.2026): по старому имени
команда выглядела как прогон тестов, хотя это долгоживущий сервер, который сам не завершается. Пакет печатал
прежнее имя, теперь — новое.

### Changed

- Строки лога `runPreviewTest` и клона БД: префикс `[preview:test]` → `[test:server]`
  (`[test:server] all N workers ready …`). Если проект ждёт готовность по тексту лога — искать новый префикс.
- Подсказка `ensureTestStack`, когда сервер не отвечает: `bun test:server` вместо `bun preview:test`.
- README: скрипт `test:server`, файл `scripts/test-host-stack/test-server.ts`, запуск фоном и тесты параллельно.

API без изменений: `runPreviewTest` и остальные экспорты те же.

## v3.0.0 — postgres: peerDependency ^4.1.1

**BREAKING.** Драйвер `postgres` (postgres-js) больше не зависимость пакета, а peer: `^4.1.1`.

Раньше пакет тянул свой `postgres ^3.4.7`. Проект на postgres-js 4 получал вторую, вложенную копию
(3.4.9 в `node_modules/@mttzzz/nuxt-claude-infra/node_modules/postgres`): typecheck видел два разных `Sql`,
а тест-стек (`ensureTestDb`, `createTestDb`) работал на 3.4.9 — версии с багом porsager/postgres#1249
(после обрыва соединения следующий запрос отклоняется устаревшей ошибкой). Теперь копия одна — проектная,
вложенного драйвера у пакета больше нет.

### Changed

- `postgres` переехал из `dependencies` в `peerDependencies` (`^4.1.1`, обязательный: его импортируют
  `host-stack` и `host-stack/db`) и в `devDependencies` (`4.1.1`, только для сборки и типов самого пакета).
  Runtime-зависимостей у пакета больше нет.
- `createTestDb({ createInstance })`: `client` типизирован именованным `Sql` из `postgres` v4
  (`import type { Sql }`), а не `postgres.Sql` из `export =` v3.

### Без изменений

Код хелперов совместим с postgres-js 4 как есть: опции клиента (`max`, `prepare: false`, `onnotice`),
`unsafe` и `end({ timeout })` те же, а единственные параметры запросов — строки (`datname = ${name}`),
поэтому «типы параметров решает сервер» (v4, `infer: false`) их не затрагивает. `sql.array()` пакет не
использовал. Проверено на реальном Postgres 18 в bun и node: `ensureTestDb` идемпотентен,
`ensureSecondaryDbsFromPrimary` клонирует через `TEMPLATE`, `truncateAll` и `disconnectTestDb` работают.

### Migration from v2.x

В проекте:
1. `postgres` в `dependencies` проекта — `^4.1.1` (проекты на 3.x остаются на `@mttzzz/nuxt-claude-infra` ^2.2.0).
2. `@mttzzz/nuxt-claude-infra` → `^3.0.0`.
3. Убрать `overrides.postgres` (`resolutions.postgres`), если он нужен был только чтобы загнать вложенную
   копию пакета на v4: после обновления в дереве и так один `postgres`.

## v2.2.0 — HOSTSTACK_SERVER_ENV_JSON

### Added

- `HOSTSTACK_SERVER_ENV_JSON` — JSON-объект `{ KEY: "value" }`, который `buildServerEnv`
  подмешивает **только** в окружение preview-серверов (после `.env.test` и `envWhitelist`,
  до per-worker overrides). Нужен для инфраструктуры, которую даёт окружение, а не проект:
  внутри дорожки это S3 её namespace (MinIO). Через `process.env` такие переменные
  пробрасывать нельзя — их увидели бы unit-тесты в том же контейнере и пошли бы в реальный
  S3 вместо in-memory заглушки. Невалидный JSON или не-строковое значение — `throw`.

## v2.1.0 — HOSTSTACK_* env overrides (дорожки/lanes)

Тесты проекта теперь могут идти внутри контейнера дорожки, где Postgres общий и живёт по
DNS-имени сервиса, а Redis свой в namespace. Чтобы не править `scripts/test-host-stack/config.ts`
в каждом проекте, инфраструктурная часть опций переопределяется из окружения.

### Added

- `src/host-stack/env-overrides.ts` — `applyEnvOverrides(o)`, вызывается в `defineHostStackConfig`
  сразу после сборки опций. Читает `HOSTSTACK_DB_BASE`, `HOSTSTACK_DB_HOST`, `HOSTSTACK_DB_PORT`,
  `HOSTSTACK_DB_USER`, `HOSTSTACK_DB_PASSWORD`, `HOSTSTACK_REDIS_HOST`, `HOSTSTACK_REDIS_PORT`,
  `HOSTSTACK_REDIS_PASSWORD`, `HOSTSTACK_REDIS_DB_BASE`. Отсутствующая переменная не трогает
  значение, нечисловой порт — `throw`. Вне дорожки переменных нет и поведение прежнее.
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` в `SAFE_SYSTEM_ENV_KEYS`: server-код (html→pdf) внутри
  контейнера должен найти системный chromium.

Порты preview-серверов не переопределяются: у контейнера свой сетевой namespace, поэтому
`portBase + workerId` приватен и одинаков у всех дорожек.

## v2.0.0 — drop bins / hooks / cli, pure TypeScript devDep

**BREAKING.** Пакет больше не содержит CLI-бинарников и Claude session hooks —
все они переехали в bash-скрипты в `~/.claude/scripts/` (commit-files, kill-zombies, sql-guard).
Глобальная установка пакета НЕ нужна. Чистый TS devDep.

### Removed

- All `bin` entries: `nci-commit-files`, `nci-kill-zombies`, `nci-hook-*` (4 hook bins)
- `src/cli/` (commit-files, kill-zombies)
- `src/hooks/` (session-start, session-end, pre-tool-use, post-tool-use)
- `src/lib/` (claude-input, commit-files-core, harness-pid, proc, ports, touched, etc.)
- `src/config.ts` (loadProjectConfig — нужен был только hooks)
- `zod` peer dep

### Migration from v1.x

В проектах:
1. Убрать `&& nci-kill-zombies` из `test:unit`/`test:component` scripts (или заменить
   на `&& bash ~/.claude/scripts/kill-zombies.sh` если нужно).
2. Если `commit-cmd` в `## Project parameters` ссылается на `nci-commit-files` —
   заменить на `bash ~/.claude/scripts/commit-files.sh "<msg>" <files...>`.
3. `bun update @mttzzz/nuxt-claude-infra` → `^2.0.0`.

В `~/.claude/`:
1. Убрать global install: `bun pm rm -g @mttzzz/nuxt-claude-infra`.
2. `~/.claude/settings.json` hooks — заменить ссылки на `nci-hook-*` на bash скрипты
   (см. `~/.claude/scripts/sql-guard.sh` — единственный нужный hook).
3. Skill `nuxt-test-infra` — удалить (целиком обсолетна).

## v1.0.0 — host-stack architecture

**BREAKING.** Полный отказ от docker per-session test-stack в пользу host-stack:
per-worker DB на локальном PG + N preview-серверов параллельно.

### Removed

- `cli/{mcp-url, mcp-server, mine, stack-ls, stack-kill, stack-prune}.ts`
  + bins `nci-mcp-*`, `nci-mine`, `nci-stack-*`
- `lib/{db, e2e, test-stack, docker}.ts`
- `configs/{vitest,playwright}-global-setup, playwright-global-teardown, playwright, vitest`
- `templates/docker-compose.test.yml`

### Added — `host-stack` module

- `defineHostStackConfig({ dbBase, portBase, redisDbBase?, envWhitelist?, ... })` — config builder
  с derived helpers (`testDbName`, `testPostgresUrl`, `testServerUrl`, `buildTestServerEnv`, etc.)
- `runPreviewTest(ctx)` — main CLI: build + spawn N preview-серверов параллельно
- `ensureTestStack(ctx)` / `ensureTestDb` / `runMigrationsIfNeeded` / `ensureSecondaryDbsFromPrimary`
  — orchestrator
- `createTestDb<TInstance>({ ctx, schema, relations, tables })` — factory per-worker drizzle pool
  + `truncateAll`
- `createUseSharedNuxt(setup)` — factory для shared Nuxt setup (consumer передаёт `setup` из
  `@nuxt/test-utils/e2e` — peer-dep, иначе vitest test-context ломается на двух копиях)
- `resolveWorkerId(workerCountDefault)` — vitest/playwright worker id resolution с modulo cap
- Setup factories: `createVitestGlobalSetup`, `createIntegrationForkInit`, `createPlaywrightGlobalSetup`

### Subpath exports

- `@mttzzz/nuxt-claude-infra/host-stack` — main API
- `@mttzzz/nuxt-claude-infra/host-stack/db` — `createTestDb`
- `@mttzzz/nuxt-claude-infra/host-stack/setup` — setup factories

### Peer dependencies

Все новые peer'ы — optional:
- `drizzle-orm` ^1.0 (для `createTestDb`)
- `@nuxt/test-utils` ^4.0 (для `createUseSharedNuxt`/setup factories)
- `vitest` ^4.0 (для setup factories)

### Migration from v0.7

```diff
# package.json
- "test:infra": "bun test test/infra"
+ "preview:test": "infisical run --env=dev -- bun scripts/test-host-stack/preview-test.ts"

# vitest.config.ts integration project
- globalSetup: ['@mttzzz/nuxt-claude-infra/configs/vitest-global-setup'],
+ globalSetup: ['./test/setup/vitest-global-setup.ts'],
+ setupFiles: ['./test/setup/integration-fork-init.ts'],
+ pool: 'forks', maxWorkers: 4, fileParallelism: true, isolate: false,
- pool: 'forks', singleFork: true, isolate: true,

# playwright.config.ts
- globalSetup: '@mttzzz/nuxt-claude-infra/configs/playwright-global-setup',
+ globalSetup: './test/setup/playwright-global-setup.ts',
+ workers: 4, fullyParallel: false,
- workers: 1,

# test/helpers/db.ts
- import { truncateAllTables, disconnectClient, resolveTestDbPort } from '@mttzzz/nuxt-claude-infra/lib/db'
+ import { createTestDb } from '@mttzzz/nuxt-claude-infra/host-stack/db'
+ export const { testDb, truncateAll, disconnectTestDb } = createTestDb({ ctx, schema, relations, tables })

# Drop docker-compose.test.yml + test/infra/* (vendor tests).
```

См. project's AGENTS.md for project-specific config / DB names / port-base.

## v0.7.5 (legacy)

Per-session docker test-stack с port-registry + Playwright MCP server.
Supported docker-compose-based isolation для multiple parallel Claude sessions.
