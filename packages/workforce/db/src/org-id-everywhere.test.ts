import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** TOR แถว 7, 65: รัน migration จริงบน PGlite — แถวเก่าถูกเติม โค้ดเก่าที่ไม่ส่ง org_id ยังเขียนได้ ค่าที่ไม่ตรงถูกปฏิเสธ */
const WEB = resolve(__dirname, '../../../database/prisma/schema/migrations');
const WF = resolve(__dirname, '../migrations');
const NAME = '20261224120000_org_id_everywhere';
const read = (name: string) => readFileSync(resolve(WEB, name, 'migration.sql'), 'utf8');
const TABLES = ['company_files.file_share_links', 'company_files.file_versions', 'core.audit_logs', 'core.department_heads', 'core.refresh_tokens', 'core.role_permissions', 'core.user_roles'];

/** ตารางที่ไม่มีรหัสบริษัทโดยตั้งใจ — ตารางใหม่ที่ไม่มีรหัสบริษัทจะทำให้เทสนี้ล้ม */
const GLOBAL = [
  'core.email_codes', // รหัสยืนยันก่อนสมัคร ยังไม่มีบริษัท
  'core.modules', 'core.permissions', // แคตตาล็อกของแพลตฟอร์ม
  'core.organizations', 'workforce.tenants', // ตัวบริษัทเอง
  'core.platform_settings', // ค่าตั้งของผู้ให้บริการระบบ
  'core.user_emoji_recent', 'core.user_tour_progress', // ค่าหน้าจอของผู้ใช้รายคน
  'workforce.schema_migrations', // เวอร์ชันฐานข้อมูล
];

describe('org_id ครบทุกตาราง', () => {
  let db: PGlite;
  let changesBefore = 0;
  let guardBefore = '';
  let tagsBefore: unknown;
  const all = async <T>(sql: string) => (await db.query<T>(sql)).rows;
  const one = async (sql: string) => Object.values((await all<Record<string, unknown>>(sql))[0]!)[0];
  const guardDef = () => one(`SELECT pg_get_functiondef('core.audit_logs_guard'::regproc)`) as Promise<string>;
  const changes = () => one(`SELECT count(*)::int FROM core.data_changes`) as Promise<number>;
  const captureTags = () => all(`SELECT tgrelid::regclass::text t, tgenabled, obj_description(oid,'pg_trigger') d FROM pg_trigger WHERE tgname='capture_change' ORDER BY 1`);
  const refused = async (sql: string, why: RegExp) => {
    await expect(db.exec(sql)).rejects.toThrow(why);
    await db.exec('ROLLBACK');
  };

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE workforce_app NOLOGIN NOBYPASSRLS`);
    const names = readdirSync(WEB).filter((f) => /^\d/.test(f)).sort();
    const run = async (name: string) => db.exec(read(name)).catch((e: Error) => { throw new Error(`${name}: ${e.message}`); });
    for (const name of names.filter((n) => n < NAME)) await run(name);

    await db.exec(`
      INSERT INTO core.organizations(id,code,slug,name,updated_at) VALUES ('o1','SM1','o1','หนึ่ง',now()),('o2','SM2','o2','สอง',now());
      INSERT INTO core.departments(id,org_id,name,updated_at) VALUES ('d1','o1','ช่าง',now()),('d2','o2','ช่าง',now());
      INSERT INTO core.users(id,org_id,email,password_hash,name,updated_at) VALUES ('u1','o1','a@x','h','ก',now()),('u2','o2','b@x','h','ข',now()),('sa',NULL,'s@x','h','ผู้ดูแล',now()),('gone','o1','g@x','h','ลาออก',now());
      INSERT INTO core.roles(id,org_id,code,name,is_system) VALUES ('r1','o1','HR','HR',false),('r2','o2','HR','HR',false),('sys',NULL,'SYSX','กลาง',true);
      INSERT INTO core.permissions(id,code) VALUES ('p1','t.a'),('p2','t.b');
      INSERT INTO core.role_permissions(role_id,permission_id) VALUES ('r1','p1'),('r2','p1'),('sys','p1');
      INSERT INTO core.user_roles(user_id,role_id) VALUES ('u1','r1'),('u1','sys'),('u2','r2'),('sa','sys');
      INSERT INTO core.department_heads(department_id,user_id) VALUES ('d1','u1'),('d2','u2');
      INSERT INTO core.refresh_tokens(id,user_id,token_hash,expires_at,revoked_at) VALUES ('t1','u1','x1',now()+interval '1 day',NULL),('t2','u2','x2',now()-interval '1 day',NULL),('t3','u1','x3',now()+interval '1 day',now()),('t4','sa','x4',now()+interval '1 day',NULL);
      INSERT INTO core.audit_logs(id,user_id,action,detail) VALUES ('a1','u1','X','{"k":1}'),('a2','u2','X',NULL),('a3','sa','X',NULL),('a4',NULL,'LOGIN_FAILED',NULL),('a5','gone','X',NULL);
      DELETE FROM core.users WHERE id='gone';
      INSERT INTO company_files.files(id,org_id,name,mime_type,size,storage_key,created_by,updated_at) VALUES ('f1','o1','a','x',1,'k','u1',now()),('f2','o2','b','x',1,'k','u2',now());
      INSERT INTO company_files.file_versions(id,file_id,version_number,storage_key,size,mime_type,uploaded_by) VALUES ('v1','f1',1,'k',1,'x','u1'),('v2','f2',1,'k',1,'x','u2');
      INSERT INTO company_files.file_share_links(id,file_id,token,created_by) VALUES ('s1','f1','tk1','u1'),('s2','f2','tk2','u2');`);
    changesBefore = await changes();
    guardBefore = await guardDef();
    tagsBefore = await captureTags();
    for (const name of names.filter((n) => n >= NAME)) await run(name);
  }, 240_000);
  afterAll(async () => {
    await db.close();
  });

  const snapshot = async () => ({
    role_permissions: await all(`SELECT role_id k, org_id FROM core.role_permissions WHERE role_id IN ('r1','r2','sys') ORDER BY 1`),
    user_roles: await all(`SELECT user_id||role_id k, org_id FROM core.user_roles ORDER BY 1`),
    department_heads: await all(`SELECT department_id k, org_id FROM core.department_heads ORDER BY 1`),
    refresh_tokens: await all(`SELECT id k, org_id FROM core.refresh_tokens ORDER BY 1`),
    audit_logs: await all(`SELECT id k, org_id FROM core.audit_logs ORDER BY 1`),
    file_versions: await all(`SELECT id k, org_id FROM company_files.file_versions ORDER BY 1`),
    file_share_links: await all(`SELECT id k, org_id FROM company_files.file_share_links ORDER BY 1`),
  });
  const filled = {
    role_permissions: [{ k: 'r1', org_id: 'o1' }, { k: 'r2', org_id: 'o2' }, { k: 'sys', org_id: null }],
    user_roles: [{ k: 'sasys', org_id: null }, { k: 'u1r1', org_id: 'o1' }, { k: 'u1sys', org_id: 'o1' }, { k: 'u2r2', org_id: 'o2' }],
    department_heads: [{ k: 'd1', org_id: 'o1' }, { k: 'd2', org_id: 'o2' }],
    refresh_tokens: [{ k: 't1', org_id: 'o1' }, { k: 't2', org_id: 'o2' }, { k: 't3', org_id: 'o1' }, { k: 't4', org_id: null }],
    // a5 = ผู้ใช้ถูกลบไปแล้ว ได้จาก actor_org_id
    audit_logs: [{ k: 'a1', org_id: 'o1' }, { k: 'a2', org_id: 'o2' }, { k: 'a3', org_id: null }, { k: 'a4', org_id: null }, { k: 'a5', org_id: 'o1' }],
    file_versions: [{ k: 'v1', org_id: 'o1' }, { k: 'v2', org_id: 'o2' }],
    file_share_links: [{ k: 's1', org_id: 'o1' }, { k: 's2', org_id: 'o2' }],
  };
  /** แถวที่ org_id ไม่ตรงกับแม่ (ไม่นับ audit_logs ที่เป็นประวัติ) */
  const mismatches = () => all(`
    SELECT 'user_roles' t FROM core.user_roles c JOIN core.users p ON p.id=c.user_id WHERE c.org_id IS DISTINCT FROM p.org_id
    UNION ALL SELECT 'refresh_tokens' FROM core.refresh_tokens c JOIN core.users p ON p.id=c.user_id WHERE c.org_id IS DISTINCT FROM p.org_id
    UNION ALL SELECT 'role_permissions' FROM core.role_permissions c JOIN core.roles p ON p.id=c.role_id WHERE c.org_id IS DISTINCT FROM p.org_id
    UNION ALL SELECT 'department_heads' FROM core.department_heads c JOIN core.departments p ON p.id=c.department_id WHERE c.org_id IS DISTINCT FROM p.org_id
    UNION ALL SELECT 'file_versions' FROM company_files.file_versions c JOIN company_files.files p ON p.id=c.file_id WHERE c.org_id IS DISTINCT FROM p.org_id
    UNION ALL SELECT 'file_share_links' FROM company_files.file_share_links c JOIN company_files.files p ON p.id=c.file_id WHERE c.org_id IS DISTINCT FROM p.org_id`);

  it('แถวเก่าถูกเติมครบ ไม่ทิ้งขยะในประวัติ และตัวกัน/ตัวบันทึกกลับเหมือนเดิม', async () => {
    expect(await snapshot()).toEqual(filled);
    expect(await mismatches()).toEqual([]);
    expect(await changes()).toBe(changesBefore);
    expect(await guardDef()).toBe(guardBefore);
    expect(guardBefore).toContain('audit_delete_ok');
    const tags = await captureTags();
    for (const t of tagsBefore as unknown[]) expect(tags).toContainEqual(t);
    expect(await all(`SELECT tgname FROM pg_trigger WHERE tgrelid='core.audit_logs'::regclass AND tgname LIKE 'audit_logs_guard%' AND tgenabled='A'`)).toHaveLength(2);
    await refused(`UPDATE core.audit_logs SET org_id='o2' WHERE id='a1'`, /audit_logs/);
    await refused(`UPDATE core.audit_logs SET org_id='o1' WHERE id='a4'`, /audit_logs/);
  });

  it('รันซ้ำได้ ไม่มีอะไรเปลี่ยน และซ่อมแถวที่ยังว่างจากรอบที่ล้มกลางทาง', async () => {
    await db.exec(read(NAME));
    expect(await snapshot()).toEqual(filled);
    expect(await changes()).toBe(changesBefore);
    await db.exec(`ALTER TABLE core.refresh_tokens DISABLE TRIGGER fill_org_id; UPDATE core.refresh_tokens SET org_id=NULL; ALTER TABLE core.refresh_tokens ENABLE TRIGGER fill_org_id;
      ALTER TABLE core.audit_logs DISABLE TRIGGER audit_logs_guard_row; UPDATE core.audit_logs SET org_id=NULL; ALTER TABLE core.audit_logs ENABLE ALWAYS TRIGGER audit_logs_guard_row`);
    await db.exec(read(NAME));
    expect(await snapshot()).toEqual(filled);
    expect(await guardDef()).toBe(guardBefore);
  });

  it('โค้ดเดิมที่ไม่ส่ง org_id: เติมให้เองทุกตาราง และยังถูกบันทึกประวัติ', async () => {
    const before = await changes();
    await db.exec(`
      INSERT INTO core.role_permissions(role_id,permission_id) VALUES ('r1','p2'),('r2','p2'),('sys','p2') ON CONFLICT DO NOTHING;
      INSERT INTO core.department_heads(department_id,user_id) VALUES ('d1','sa') ON CONFLICT DO NOTHING;
      INSERT INTO core.refresh_tokens(id,user_id,token_hash,expires_at) VALUES ('n1','u2','n1',now());
      INSERT INTO core.audit_logs(id,user_id,action) VALUES ('n1','u2','X'),('n2',NULL,'X');
      INSERT INTO company_files.file_versions(id,file_id,version_number,storage_key,size,mime_type,uploaded_by) VALUES ('n1','f2',2,'k',1,'x','u2');
      INSERT INTO company_files.file_share_links(id,file_id,token,created_by) VALUES ('n1','f2','n1','u2');
      DELETE FROM core.user_roles WHERE user_id='u2'; INSERT INTO core.user_roles(user_id,role_id) VALUES ('u2','r2')`);
    expect(await mismatches()).toEqual([]);
    expect(await one(`SELECT org_id FROM core.refresh_tokens WHERE id='n1'`)).toBe('o2');
    expect(await all(`SELECT id, org_id FROM core.audit_logs WHERE id IN ('n1','n2') ORDER BY 1`)).toEqual([{ id: 'n1', org_id: 'o2' }, { id: 'n2', org_id: null }]);
    expect(await one(`SELECT org_id FROM core.data_changes WHERE table_name='company_files.file_share_links' ORDER BY id DESC LIMIT 1`)).toBe('o2');
    expect(await changes()).toBe(before + 7);
  });

  it('ค่าที่ไม่ตรงกับแม่ถูกปฏิเสธทุกตาราง ทั้งเพิ่มและแก้', async () => {
    for (const sql of [
      `INSERT INTO core.role_permissions(role_id,permission_id,org_id) VALUES ('r1','p2','o2')`,
      `INSERT INTO core.role_permissions(role_id,permission_id,org_id) VALUES ('sys','p2','o1')`,
      `INSERT INTO core.user_roles(user_id,role_id,org_id) VALUES ('u1','r2','o2')`,
      `INSERT INTO core.department_heads(department_id,user_id,org_id) VALUES ('d1','u2','o2')`,
      `INSERT INTO core.refresh_tokens(id,user_id,token_hash,expires_at,org_id) VALUES ('z','u1','z',now(),'o2')`,
      `INSERT INTO core.audit_logs(id,user_id,action,org_id) VALUES ('z','u1','X','o2')`,
      `INSERT INTO core.audit_logs(id,action,org_id) VALUES ('z','X','o1')`,
      `INSERT INTO company_files.file_versions(id,file_id,version_number,storage_key,size,mime_type,uploaded_by,org_id) VALUES ('z','f1',9,'k',1,'x','u1','o2')`,
      `INSERT INTO company_files.file_share_links(id,file_id,token,created_by,org_id) VALUES ('z','f1','z','u1','o2')`,
      `UPDATE core.role_permissions SET org_id='o2' WHERE role_id='r1'`,
      `UPDATE core.user_roles SET org_id='o2' WHERE user_id='u1'`,
      `UPDATE core.department_heads SET org_id='o2' WHERE department_id='d1'`,
      `UPDATE core.refresh_tokens SET org_id='o2' WHERE id='t1'`,
      `UPDATE company_files.file_versions SET org_id='o2' WHERE id='v1'`,
      `UPDATE company_files.file_share_links SET org_id='o2' WHERE id='s1'`,
    ]) await refused(sql, /ไม่ตรงกับตารางแม่/);
    // ส่งค่าที่ถูกก็ได้ · ตั้งว่าง = คิดให้ใหม่ · ย้ายแม่ = ตามแม่
    await db.exec(`INSERT INTO core.refresh_tokens(id,user_id,token_hash,expires_at,org_id) VALUES ('ok','u1','ok',now(),'o1');
      UPDATE core.refresh_tokens SET org_id=NULL WHERE id='ok'; UPDATE company_files.file_versions SET file_id='f1', version_number=5 WHERE id='n1'`);
    expect(await one(`SELECT org_id FROM core.refresh_tokens WHERE id='ok'`)).toBe('o1');
    expect(await one(`SELECT org_id FROM company_files.file_versions WHERE id='n1'`)).toBe('o1');
    expect(await mismatches()).toEqual([]);
  });

  it('ย้ายผู้ใช้ข้ามบริษัท (ลำดับเดียวกับ moveUserOrgAction): บทบาทกลางและใบเข้าสู่ระบบย้ายตาม ประวัติเก่าอยู่บริษัทเดิม', async () => {
    await db.exec(`BEGIN; DELETE FROM core.user_roles ur USING core.roles r WHERE r.id=ur.role_id AND ur.user_id='u1' AND NOT r.is_system;
      DELETE FROM core.department_heads WHERE user_id='u1'; UPDATE core.users SET org_id='o2', department_id=NULL WHERE id='u1';
      INSERT INTO core.user_roles(user_id,role_id) VALUES ('u1','r2'); UPDATE core.refresh_tokens SET revoked_at=now() WHERE user_id='u1' AND revoked_at IS NULL; COMMIT`);
    expect(await all(`SELECT role_id, org_id FROM core.user_roles WHERE user_id='u1' ORDER BY 1`)).toEqual([{ role_id: 'r2', org_id: 'o2' }, { role_id: 'sys', org_id: 'o2' }]);
    expect(await all(`SELECT DISTINCT org_id FROM core.refresh_tokens WHERE user_id='u1'`)).toEqual([{ org_id: 'o2' }]);
    expect(await one(`SELECT org_id FROM core.audit_logs WHERE id='a1'`)).toBe('o1');
    await db.exec(`UPDATE core.roles SET org_id='o2', code='HR9' WHERE id='r1'; UPDATE core.departments SET org_id='o2' WHERE id='d1'; UPDATE company_files.files SET org_id='o2' WHERE id='f1'`);
    expect(await mismatches()).toEqual([]);
    expect(await one(`SELECT org_id FROM company_files.file_share_links WHERE id='s1'`)).toBe('o2');
  });

  it('ลบผู้ใช้ได้เหมือนเดิม ประวัติยังรู้บริษัท', async () => {
    await db.exec(`DELETE FROM core.users WHERE id='u2'`);
    expect(await all(`SELECT user_id, org_id, actor_id, actor_org_id FROM core.audit_logs WHERE id='a2'`)).toEqual([{ user_id: null, org_id: 'o2', actor_id: 'u2', actor_org_id: 'o2' }]);
  });

  it('ทุกตารางของเว็บและระบบบุคคลมีรหัสบริษัท ยกเว้นข้อมูลกลางที่ระบุไว้ · 7 ตารางมี index', async () => {
    await db.exec(`CREATE SCHEMA IF NOT EXISTS workforce; CREATE TABLE workforce.schema_migrations(version int primary key, name text, checksum text, applied_at timestamptz default now(), applied_by text, notes text)`);
    for (const f of readdirSync(WF).sort()) await db.exec(readFileSync(resolve(WF, f), 'utf8'));
    const without = await all<{ t: string }>(`SELECT n.nspname||'.'||c.relname t FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind IN ('r','p') AND NOT c.relispartition AND n.nspname NOT IN ('pg_catalog','information_schema','public') AND n.nspname NOT LIKE 'pg\\_%'
        AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND NOT a.attisdropped AND a.attname IN ('org_id','tenant_id'))`);
    expect(without.map((r) => r.t).sort()).toEqual([...GLOBAL].sort());
    const indexed = await all<{ t: string }>(`SELECT DISTINCT i.indrelid::regclass::text t FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0] WHERE a.attname='org_id'`);
    for (const t of TABLES) expect(indexed.map((r) => r.t)).toContain(t);
  }, 60_000);
});
