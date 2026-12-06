import EmbeddedPostgres from 'embedded-postgres';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 5434;
const URL = `postgresql://poeage:poeage@localhost:${PORT}/poeage_test`;

// Throwaway PostgreSQL instance so tests never touch development data.
export default async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'poeage-test-pg-'));
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'poeage', password: 'poeage', port: PORT, persistent: false });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('poeage_test');
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: URL }, stdio: 'pipe' });
  return async () => {
    await pg.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}
