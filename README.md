# @mttzzz/nuxt-claude-infra

Test infrastructure + Claude Code session hooks для Nuxt-проектов.

## Что внутри

### `host-stack` — параллельный test-стек

Per-worker DB (`{dbBase}_w{1..N}`) + N preview-серверов параллельно (port `portBase+1..portBase+N`).
Каждый worker полностью изолирован: своя БД, свой Redis db, свой порт. Тестовый прогон масштабируется ×N.

**Архитектура:**

1. `bun test:server` — сервер тестов, долгоживущий процесс: сам не завершается, запускать фоном или в отдельном терминале:
   - Hash inputs (`server/`, `app/`, `shared/`, `modules/` + key configs) → если изменилось, `bun nuxt build`
   - `ensureTestDb` worker 1 + `drizzle-kit migrate`
   - Клон в worker 2..N через `CREATE DATABASE TEMPLATE` (быстро vs N×migrate)
   - Spawn N процессов `bun run .output/server/index.mjs` с per-worker env (port, POSTGRES_URL, REDIS_DB)
   - Wait for all `/api/health/ready` → READY

2. `bun test:integration` (или e2e) — другой терминал:
   - vitest globalSetup → `ensureTestStack` (повторно проверяет health, миграции через hash-cache no-op)
   - Per-fork `setupFiles` → выставляет `NUXT_TEST_HOST` по `VITEST_POOL_ID` (modulo на N)
   - Каждый fork целится в свой preview-сервер + свою БД (через `resolveWorkerId`)

**Безопасность (важно):** `buildTestServerEnv` НЕ пробрасывает `process.env` — иначе тесты могут случайно
слать реальные емейлы через прод Resend / Telegram / etc. Test-сервер получает только:
- safe system vars (PATH, HOME, SHELL, TZ)
- dummy NUXT_* из `.env.test` проекта
- per-worker DB / port / Redis db
- осознанный `envWhitelist` (например, для read-only внутренних API)

См. `src/host-stack/define-config.ts:buildServerEnv` + tests `host-stack-server-env.test.ts`.

### Quick start

5 файлов в проекте, ~25 строк всего:

```ts
// scripts/test-host-stack/config.ts
import { defineHostStackConfig } from '@mttzzz/nuxt-claude-infra/host-stack'
export const hostStack = defineHostStackConfig({
  dbBase: 'my_app_test',
  portBase: 3100,
  redisDbBase: 10,
  envWhitelist: ['NUXT_INTERNAL_API_SECRET'], // optional
})

// scripts/test-host-stack/test-server.ts
import { runPreviewTest } from '@mttzzz/nuxt-claude-infra/host-stack'
import { hostStack } from './config'
await runPreviewTest(hostStack)

// test/helpers/db.ts
import { createTestDb } from '@mttzzz/nuxt-claude-infra/host-stack/db'
import type { drizzle } from 'drizzle-orm/postgres-js'
import { hostStack } from '~~/scripts/test-host-stack/config'
import { relations } from '~~/server/db/relations'
import * as schema from '~~/server/db/schema'

type DB = ReturnType<typeof drizzle<typeof schema, typeof relations>>
export const { testDb, truncateAll, disconnectTestDb } = createTestDb<DB>({
  ctx: hostStack,
  schema,
  relations,
  tables: ['users', 'companies', /* ... */] as const,
})

// test/helpers/use-shared-nuxt.ts
import { setup } from '@nuxt/test-utils/e2e'
import { createUseSharedNuxt } from '@mttzzz/nuxt-claude-infra/host-stack'
export const useSharedNuxt = createUseSharedNuxt(setup)

// test/setup/{vitest-global-setup, integration-fork-init, playwright-global-setup}.ts
// каждый — 3 строки: импорт + дефолт-экспорт create*Setup(hostStack)

// test/e2e/fixtures.ts (per-worker host)
import { expect, test as base } from '@nuxt/test-utils/playwright'
import { hostStack } from '~~/scripts/test-host-stack/config'

export const test = base.extend({
  nuxt: [
    async ({}, use, workerInfo) => {
      const workerId = workerInfo.parallelIndex + 1
      const host = hostStack.testServerUrl(workerId)
      process.env.NUXT_TEST_HOST = host
      await use({ host, browser: true, setupTimeout: 60_000 })
    },
    { scope: 'worker' },
  ],
})
export { expect }
```

**vitest.config.ts** integration project:

```ts
{
  name: 'integration',
  environment: 'node',
  include: ['test/integration/**/*.test.ts'],
  globalSetup: ['./test/setup/vitest-global-setup.ts'],
  setupFiles: ['./test/setup/integration-fork-init.ts'],
  pool: 'forks',
  maxWorkers: 4,
  fileParallelism: true,
  isolate: false,
  hookTimeout: 180_000,
  testTimeout: 30_000,
}
```

**playwright.config.ts:**

```ts
{
  workers: 4,
  fullyParallel: false, // file-level batching экономит browser contexts
  globalSetup: './test/setup/playwright-global-setup.ts',
}
```

**package.json:**

```json
"test:server": "infisical run --env=dev -- bun scripts/test-host-stack/test-server.ts"
```

### Запуск

```bash
# Фоном (или в отдельном терминале): спавнит 4 сервера тестов и не завершается.
# Готов, когда печатает «[test:server] all 4 workers ready» и /api/health/ready отвечает 200.
bun test:server &

# Тесты идут параллельно с ним
bun test:integration   # 4 forks × per-worker DB
bun test:e2e           # 4 playwright workers × per-worker host
```

Сменить число workers: `TEST_WORKERS=8 bun test:server` (и тестовая команда тем же).

### Peer dependencies

- `postgres` ^4.1.1 — **обязательный** (с v3.0.0). Драйвер test-хелперов (`ensureTestDb`, `ensureTestStack`,
  `createTestDb`). Пакет не тянет свою копию, а берёт ту, что стоит у проекта: в дереве ровно один `postgres`,
  и `Sql`, который получает `createInstance(client)`, — тот самый тип, что ждёт `drizzle-orm/postgres-js`.
  Проекты на postgres-js 3.x остаются на `@mttzzz/nuxt-claude-infra` ^2.
- `@nuxt/test-utils` ^4.0 (для setup factories)
- `vitest` ^4.0 (для setup factories)
- `drizzle-orm` ^1.0 (для `createTestDb`) — провайдится консьюмером

`@nuxt/test-utils` и `vitest` — optional: нужны только если используешь соответствующий subpath.

## v2.0 — pure TypeScript devDep

Пакет НЕ содержит CLI-бинарников и Claude session hooks. Все они переехали в bash-скрипты
в [`~/.claude/scripts/`](https://github.com/mttzzz/claude-config) (commit-files, kill-zombies, sql-guard).
Глобальная установка пакета НЕ требуется.

## Migration

См. [CHANGELOG.md](./CHANGELOG.md).
