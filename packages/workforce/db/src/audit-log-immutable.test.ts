import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * TOR แถว 144: core.audit_logs แก้ไม่ได้ และลบไม่ได้ภายใน 90 วัน
 * ตารางนี้เป็นของเว็บ (Prisma) — เทสอยู่ที่นี่เพราะแพ็กเกจนี้มี PGlite ให้รัน migration จริงได้โดยไม่ต้องมีฐาน
 */
const migration = (name: string) =>
  readFileSync(resolve(__dirname, '../../../database/prisma/schema/migrations', name, 'migration.sql'), 'utf8');

describe('core.audit_logs immutability', () => {
  let db: PGlite;
  const run = (sql: string) => db.exec(sql);
  const blocked = async (sql: string) => {
    await expect(run(sql)).rejects.toThrow(/audit_logs/);
  };

  beforeAll(async () => {
    db = new PGlite();
    const table = migration('20260718071930_init').match(/CREATE TABLE "core"\."audit_logs"[\s\S]*?\);/)![0];
    await run(`CREATE SCHEMA core; CREATE TABLE core.users(id text primary key); ${table}
      ALTER TABLE core.audit_logs ADD FOREIGN KEY (user_id) REFERENCES core.users(id) ON DELETE SET NULL;`);
    await run(migration('20261220090000_audit_log_immutable'));
    await run(`INSERT INTO core.users VALUES ('u1');
      INSERT INTO core.audit_logs(id,user_id,action) VALUES ('new','u1','X');
      INSERT INTO core.audit_logs(id,user_id,action,created_at) VALUES ('old','u1','X', now() - interval '91 days');`);
  });
  afterAll(async () => {
    await db.close();
  });

  it('blocks update, truncate and deleting recent rows', async () => {
    await blocked(`UPDATE core.audit_logs SET action='Y' WHERE id='new'`);
    await blocked(`UPDATE core.audit_logs SET user_id=NULL, action='Y' WHERE id='new'`);
    await blocked(`DELETE FROM core.audit_logs WHERE id='new'`);
    await blocked(`TRUNCATE core.audit_logs`);
  });

  it('allows purging rows older than 90 days and deleting a user', async () => {
    await run(`DELETE FROM core.audit_logs WHERE id='old'`);
    await run(`DELETE FROM core.users WHERE id='u1'`);
    const { rows } = await db.query(`SELECT id, user_id FROM core.audit_logs`);
    expect(rows).toEqual([{ id: 'new', user_id: null }]);
  });

  it('maintenance switch works only inside its own transaction', async () => {
    await run(`BEGIN; SET LOCAL smartboss.audit_purge='on'; DELETE FROM core.audit_logs WHERE id='new'; COMMIT`);
    await run(`INSERT INTO core.audit_logs(id,action) VALUES ('n2','X')`);
    await blocked(`DELETE FROM core.audit_logs WHERE id='n2'`);
  });
});
