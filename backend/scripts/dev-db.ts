// Local development database (no Docker required). Production uses PostgreSQL via docker-compose.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const dir = process.env.DEV_PG_DIR ?? join(homedir(), '.poeage', 'pgdata');
const port = Number(process.env.DEV_PG_PORT ?? 5433);
const dbName = process.env.DEV_PG_DB ?? 'poeage';

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'poeage',
    password: 'poeage',
    port,
    persistent: true,
  });
  if (!existsSync(join(dir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase(dbName);
  } catch {
    // database already exists
  }
  console.log(`Postgres ready: postgresql://poeage:poeage@localhost:${port}/${dbName}`);
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  setInterval(() => undefined, 1 << 30);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
