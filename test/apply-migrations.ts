import type { D1Migration } from "@cloudflare/vitest-plugin";
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

type EnvWithMigrations = Env & {
  TEST_MIGRATIONS?: D1Migration[];
};

const migrations = (env as EnvWithMigrations).TEST_MIGRATIONS;
if (migrations && migrations.length > 0) {
  await applyD1Migrations(env.DB, migrations);
}
