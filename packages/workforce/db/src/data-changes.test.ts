import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** TOR แถว 144: trigger บันทึกการแก้/ลบ (รัน migration จริงของเว็บบน PGlite) */
describe('core.data_changes', () => {
  let db: PGlite;
  const rows = async () => (await db.query<{ op: string; org_id: string; before: { amount: number } }>('SELECT op, org_id, before FROM core.data_changes ORDER BY id')).rows;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE SCHEMA core; CREATE SCHEMA salary;
      CREATE TABLE salary.rates(id int primary key, org_id text, amount int, updated_at timestamptz default now());`);
    await db.exec(readFileSync(resolve(__dirname, '../../../database/prisma/schema/migrations/20261220130000_data_changes/migration.sql'), 'utf8'));
    await db.exec(`INSERT INTO salary.rates(id, org_id, amount) VALUES (1,'o1',100)`);
  });
  afterAll(async () => {
    await db.close();
  });

  it('records changes and deletes, skips no-op updates', async () => {
    await db.exec(`UPDATE salary.rates SET updated_at = now() WHERE id = 1`);
    expect(await rows()).toEqual([]);
    await db.exec(`UPDATE salary.rates SET amount = 200 WHERE id = 1`);
    await db.exec(`DELETE FROM salary.rates WHERE id = 1`);
    expect((await rows()).map((r) => [r.op, r.org_id, r.before.amount])).toEqual([['UPDATE', 'o1', 100], ['DELETE', 'o1', 200]]);
  });

  it('cannot be edited, and a logging failure never blocks the real write', async () => {
    await expect(db.exec(`UPDATE core.data_changes SET op = 'X'`)).rejects.toThrow(/data_changes/);
    await expect(db.exec(`DELETE FROM core.data_changes`)).rejects.toThrow(/data_changes/);
    await db.exec(`INSERT INTO salary.rates(id, org_id, amount) VALUES (2,'o1',1); ALTER TABLE core.data_changes RENAME TO gone;`);
    await db.exec(`UPDATE salary.rates SET amount = 2 WHERE id = 2`);
    expect((await db.query<{ amount: number }>('SELECT amount FROM salary.rates WHERE id = 2')).rows[0]!.amount).toBe(2);
    await db.exec(`ALTER TABLE core.gone RENAME TO data_changes`);
  });
});
