import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** TOR แถว 144: รัน migration จริงทุกไฟล์ของเว็บและระบบบุคคลบน PGlite แล้วลองเขียนจริง */
const WEB = resolve(__dirname, '../../../database/prisma/schema/migrations');
const WF = resolve(__dirname, '../migrations');
const NAME = '20261224100000_data_changes_complete';
const read = (name: string) => readFileSync(resolve(WEB, name, 'migration.sql'), 'utf8');
type Row = { table_name: string; op: string; org_id: string | null; before: Record<string, unknown>; after: Record<string, unknown> | null; actor_id: string | null; actor_name: string | null };

describe('core.data_changes ครบทุกตาราง', () => {
  let db: PGlite;
  let mark = 0;
  const all = async <T>(sql: string) => (await db.query<T>(sql)).rows;
  /** แถวที่เพิ่งเกิดจากคำสั่งนี้ */
  const logged = async (sql: string) => {
    mark = Number((await all<{ m: number }>('SELECT COALESCE(max(id),0)::int m FROM core.data_changes'))[0]!.m);
    await db.exec(sql);
    return all<Row>(`SELECT * FROM core.data_changes WHERE id > ${mark} ORDER BY id`);
  };
  const attach = async () => new Map((await all<{ table_name: string; result: string }>('SELECT * FROM core.attach_change_triggers()')).map((r) => [r.table_name, r.result]));

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE workforce_app NOLOGIN NOBYPASSRLS`);
    for (const name of readdirSync(WEB).filter((f) => /^\d/.test(f)).sort()) {
      if (name <= NAME) await db.exec(read(name)).catch((e: Error) => { throw new Error(`${name}: ${e.message}`); });
    }
  }, 180_000);
  afterAll(async () => {
    await db.close();
  });

  it('ฐานใหม่: ตารางระบบบุคคลยังไม่มีก็ผ่าน เรียกซ้ำหลังสร้างแล้วติดครบ และรอบถัดไปไม่แตะอะไร', async () => {
    const first = await attach();
    expect([...first].filter(([t, r]) => !t.startsWith('workforce.') && !/ok$/.test(r))).toEqual([]);
    expect(first.get('workforce.compensation_rates')).toBe('missing');
    // ตัวรัน migration ของระบบบุคคลสร้างตารางนี้ก่อนไฟล์แรก (migrator.ts)
    await db.exec(`CREATE SCHEMA IF NOT EXISTS workforce; CREATE TABLE workforce.schema_migrations(version int primary key, name text, checksum text, applied_at timestamptz default now(), applied_by text, notes text)`);
    for (const f of readdirSync(WF).sort()) await db.exec(readFileSync(resolve(WF, f), 'utf8')).catch((e: Error) => { throw new Error(`${f}: ${e.message}`); });
    const second = await attach();
    expect([...second].filter(([, r]) => !/ok$|^attached$/.test(r))).toEqual([]);
    expect(second.get('workforce.compensation_rates')).toBe('attached');
    expect([...(await attach()).values()].every((r) => /ok$/.test(r))).toBe(true);
    // ไฟล์ migration เองก็รันซ้ำได้
    await db.exec(read(NAME));
  }, 60_000);

  it('ชื่อช่องในรายการมีจริงทุกช่อง', async () => {
    expect(await all(`SELECT s.tbl, c FROM core.change_trigger_spec() s, unnest(string_to_array(s.cols, ',') || string_to_array(s.keep, ',')) c
      WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass(s.tbl) AND a.attname = c AND NOT a.attisdropped)`)).toEqual([]);
  });

  it('ให้สิทธิ์ ให้บทบาท ถูกบันทึกพร้อมบริษัทและคนทำ', async () => {
    await db.exec(`INSERT INTO core.organizations(id,code,slug,name,updated_at) VALUES ('o1','SM1','o1','บริษัท',now());
      INSERT INTO core.users(id,org_id,email,password_hash,name,updated_at) VALUES ('u1','o1','a@x','HASH1','สมชาย',now()),('boss','o1','b@x','HASH2','บอส',now());
      INSERT INTO core.roles(id,org_id,code,name) VALUES ('r1','o1','HR','HR');
      INSERT INTO core.permissions(id,code) VALUES ('p1','test.perm')`);
    const rows = await logged(`BEGIN; SELECT set_config('smartboss.actor','boss',true);
      INSERT INTO core.role_permissions(role_id,permission_id) VALUES ('r1','p1'); INSERT INTO core.user_roles(user_id,role_id) VALUES ('u1','r1'); COMMIT`);
    expect(rows.map((r) => [r.table_name, r.op, r.org_id, r.actor_id, r.actor_name])).toEqual([
      ['core.role_permissions', 'INSERT', 'o1', 'boss', 'บอส'],
      ['core.user_roles', 'INSERT', 'o1', 'boss', 'บอส'],
    ]);
    expect(rows[0]!.after).toEqual({ role_id: 'r1', permission_id: 'p1' });
    // transaction ถัดไปบนสายเดิมต้องไม่ติดชื่อคนก่อน
    expect((await logged(`DELETE FROM core.user_roles WHERE user_id='u1'`))[0]).toMatchObject({ op: 'DELETE', actor_id: null, after: null });
  });

  it('ผู้ใช้: ไม่เก็บค่าลับ ล็อกอินไม่บันทึก', async () => {
    const stored = JSON.stringify(await all(`SELECT before, after FROM core.data_changes WHERE table_name='core.users'`));
    expect(stored).toContain('a@x');
    expect(stored).not.toMatch(/HASH|password|totp/);
    expect(await logged(`UPDATE core.users SET failed_logins=3, locked_until=now(), password_hash='NEW', totp_secret='S', updated_at=now() WHERE id='u1'`)).toEqual([]);
    expect((await logged(`UPDATE core.users SET is_active=false, password_hash='N2' WHERE id='u1'`))[0]!.after).toEqual({ id: 'u1', org_id: 'o1', department_id: null, is_active: false });
  });

  it('ค่าลับในตารางอื่นถูกปิด และค่าก้อนใหญ่ถูกตัด', async () => {
    await db.exec(`INSERT INTO core.org_invitations(id,org_id,kind,role_code,token_hash,invited_by,expires_at) VALUES ('i1','o1','link','HR','TOKENX','boss',now())`);
    const [inv] = await all<Row>(`SELECT * FROM core.data_changes WHERE table_name='core.org_invitations'`);
    expect(inv!.after!.token_hash).toBe('***');
    expect(inv!.actor_id).toBe('boss');
    const [po] = await logged(`INSERT INTO maintenance.purchase_orders(id,org_id,code,title,updated_at) VALUES ('po1','o1','PO1','ของ',now());
      UPDATE maintenance.purchase_orders SET reminded_key='x' WHERE id='po1';
      UPDATE maintenance.purchase_orders SET total_price=250, items=to_jsonb(repeat('x',9000)) WHERE id='po1'`);
    expect(po).toMatchObject({ op: 'UPDATE', before: { total_price: 0 }, after: { total_price: 250, items: { size: 9002 } } });
    expect(JSON.stringify(po).length).toBeLessThan(3000);
  });

  it('งานบนบอร์ด: แก้ไม่บันทึก ลบบันทึกโดยไม่มีก้อนข้อมูล · ก้อน stores ไม่บันทึกเลย', async () => {
    expect(await logged(`INSERT INTO report_task.tasks(org_id,id,code,title,status,priority,task_mode,assigned_by_id,assignee_ids,start_date,due_date,data,updated_at)
      VALUES ('o1','t1','T1','งาน','todo','low','x','boss','{}','','','{"big":1}',now()); UPDATE report_task.tasks SET title='ใหม่', data='{"big":2}' WHERE id='t1';
      INSERT INTO report_task.stores(org_id,key,data,updated_at) VALUES ('o1','k','{}',now()); DELETE FROM report_task.stores`)).toEqual([]);
    const [t] = await logged(`DELETE FROM report_task.tasks WHERE id='t1'`);
    expect(t!.before).toMatchObject({ code: 'T1', title: 'ใหม่' });
    expect(t!.before).not.toHaveProperty('data');
  });

  it('ลบข้อความแชท: จดว่าลบ ไม่เก็บเนื้อความ', async () => {
    await db.exec(`INSERT INTO chat.channels(id,org_id,type,created_by_id) VALUES ('c1','o1','group','boss'); INSERT INTO chat.messages(id,org_id,channel_id,author_id,body) VALUES ('m1','o1','c1','u1','ความลับ')`);
    expect(await logged(`UPDATE chat.messages SET body='แก้' WHERE id='m1'`)).toEqual([]);
    const [m] = await logged(`UPDATE chat.messages SET deleted_at=now() WHERE id='m1'`);
    expect(m!.after).toMatchObject({ id: 'm1' });
    expect(JSON.stringify(m)).not.toContain('แก้');
  });

  it('คะแนน: เพิ่มและลบถูกบันทึก', async () => {
    const rows = await logged(`INSERT INTO core.performance_events(id,org_id,user_id,source,category,points,occurred_at,created_by) VALUES ('e1','o1','u1','report_task','task_late',-3,now(),'boss');
      DELETE FROM core.performance_events WHERE id='e1'`);
    expect(rows.map((r) => [r.op, r.actor_id])).toEqual([['INSERT', 'boss'], ['DELETE', null]]);
  });

  it('role ของแอปที่ถูก RLS คุมก็บันทึกได้ และรู้ว่าใครทำ', async () => {
    const [r] = await logged(`BEGIN; SET LOCAL ROLE workforce_app; SELECT set_config('daily_worker.org_id','o1',true), set_config('smartboss.actor','boss',true);
      INSERT INTO daily_worker.settings(org_id,ot_percent,updated_by) VALUES ('o1',150,'boss'); COMMIT`);
    expect(r).toMatchObject({ table_name: 'daily_worker.settings', op: 'INSERT', org_id: 'o1', actor_id: 'boss' });
  });

  it('ลบผู้ใช้ (ทีละหลายคน) แล้วประวัติเก่ายังรู้ว่าเป็นใคร', async () => {
    await db.exec(`INSERT INTO core.audit_logs(id,user_id,action) VALUES ('a1','u1','X'),('a2','boss','Y')`);
    await expect(db.exec(`UPDATE core.audit_logs SET user_id=NULL WHERE id='a1'`)).rejects.toThrow(/audit_logs/);
    await expect(db.exec(`UPDATE core.audit_logs SET actor_name='ปลอม' WHERE id='a1'`)).rejects.toThrow(/audit_logs/);
    await db.exec(`DELETE FROM core.users WHERE id IN ('u1','boss')`);
    expect(await all(`SELECT id,user_id,actor_id,actor_name,actor_org_id FROM core.audit_logs WHERE id IN ('a1','a2') ORDER BY id`)).toEqual([
      { id: 'a1', user_id: null, actor_id: 'u1', actor_name: 'สมชาย', actor_org_id: 'o1' },
      { id: 'a2', user_id: null, actor_id: 'boss', actor_name: 'บอส', actor_org_id: 'o1' },
    ]);
  });

  it('แก้/ลบประวัติไม่ได้ใน 90 วัน แม้ตั้งช่อง purge หรือปิด trigger ทั้ง session', async () => {
    await db.exec(`INSERT INTO maintenance.activity_logs(id,org_id,entity,action,summary) VALUES ('l1','o1','settings','update','x');
      INSERT INTO maintenance.activity_logs(id,org_id,entity,action,summary,created_at) VALUES ('l0','o1','settings','update','x', now() - interval '91 days')`);
    const purge = (sql: string) => `BEGIN; SET LOCAL smartboss.audit_purge='on'; SET LOCAL smartboss.audit_purge_reason='ทดสอบ'; ${sql}; COMMIT`;
    const no = async (sql: string) => {
      await expect(db.exec(sql)).rejects.toThrow(/ไม่ได้/);
      await db.exec('ROLLBACK');
    };
    for (const t of ['core.data_changes', 'core.audit_logs', 'maintenance.activity_logs']) {
      await no(`DELETE FROM ${t} WHERE created_at > now() - interval '1 day'`);
      await no(`UPDATE ${t} SET created_at = created_at - interval '1 year'`);
      await no(`TRUNCATE ${t}`);
      await no(purge(`DELETE FROM ${t} WHERE created_at > now() - interval '1 day'`));
      await no(`BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM ${t} WHERE created_at > now() - interval '1 day'; COMMIT`);
    }
    await db.exec(`DELETE FROM maintenance.activity_logs WHERE id='l0'`);
    expect(await all(`SELECT id FROM maintenance.activity_logs`)).toEqual([{ id: 'l1' }]);

    // ผู้ดูแลฐานคนละบัญชีกับเว็บ + เหตุผล = ลบได้ และทิ้งร่องรอยที่ลบต่อไม่ได้
    await db.exec(`CREATE ROLE dba SUPERUSER LOGIN; SET SESSION AUTHORIZATION dba`);
    await no(`BEGIN; SET LOCAL smartboss.audit_purge='on'; DELETE FROM maintenance.activity_logs; COMMIT`);
    const trace = await logged(purge(`DELETE FROM maintenance.activity_logs WHERE id='l1'`));
    expect(trace.map((r) => [r.op, r.table_name, r.actor_id, r.after])).toEqual([['PURGE', 'maintenance.activity_logs', 'db:dba', { reason: 'ทดสอบ' }]]);
    await no(purge(`DELETE FROM core.data_changes WHERE op='PURGE'`));
    await db.exec(`RESET SESSION AUTHORIZATION`);
  });

  it('บันทึกพลาดไม่ทำให้งานหลักล้ม', async () => {
    await db.exec(`ALTER TABLE core.data_changes RENAME TO gone; UPDATE core.roles SET name='ใหม่' WHERE id='r1'; ALTER TABLE core.gone RENAME TO data_changes`);
    expect(await all(`SELECT name FROM core.roles WHERE id='r1'`)).toEqual([{ name: 'ใหม่' }]);
  });
});
