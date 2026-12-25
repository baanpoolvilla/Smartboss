import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** TOR แถว 144: การลบที่เพิ่มใน 20261227100000 และแถวย่อเมื่อบันทึกพลาด — รัน migration เว็บทุกไฟล์ */
const WEB = resolve(__dirname, '../../../database/prisma/schema/migrations');
const NAME = '20261227100000_data_changes_deletions';
type Row = { table_name: string; op: string; org_id: string | null; before: Record<string, unknown>; after: Record<string, unknown> | null; actor_id: string | null };

describe('core.data_changes: การลบที่เคยตกหล่น', () => {
  let db: PGlite;
  const all = async <T>(sql: string) => (await db.query<T>(sql)).rows;
  const logged = async (sql: string) => {
    const mark = Number((await all<{ m: number }>('SELECT COALESCE(max(id),0)::int m FROM core.data_changes'))[0]!.m);
    await db.exec(sql);
    return all<Row>(`SELECT * FROM core.data_changes WHERE id > ${mark} ORDER BY id`);
  };

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE workforce_app NOLOGIN NOBYPASSRLS`);
    for (const name of readdirSync(WEB).filter((f) => /^\d/.test(f)).sort()) {
      await db.exec(readFileSync(resolve(WEB, name, 'migration.sql'), 'utf8')).catch((e: Error) => { throw new Error(`${name}: ${e.message}`); });
    }
    // รันซ้ำได้
    await db.exec(readFileSync(resolve(WEB, NAME, 'migration.sql'), 'utf8'));
    await db.exec(`INSERT INTO core.organizations(id,code,slug,name,updated_at) VALUES ('o1','SM1','o1','บริษัท',now());
      INSERT INTO core.users(id,org_id,email,password_hash,name,updated_at) VALUES ('u1','o1','a@x','H','สมชาย',now())`);
  }, 180_000);
  afterAll(async () => {
    await db.close();
  });

  it('ทุกตารางในรายการติดตัวบันทึกแล้ว', async () => {
    const rows = await all<{ t: string }>(`SELECT tgrelid::regclass::text t FROM pg_trigger WHERE tgname = 'capture_change'`);
    const have = rows.map((r) => r.t);
    for (const t of ['chat.stickers', 'chat.sticker_packs', 'chat.album_items', 'chat.channel_members', 'chat.keep_items', 'chat.keep_collections', 'chat.files', 'company_files.file_versions', 'maintenance.work_order_upload_links', 'ads.ads_kpi_benchmarks']) {
      expect(have).toContain(t);
    }
  });

  it('ลบสติกเกอร์: บันทึกพร้อมบริษัทและคนทำ', async () => {
    await db.exec(`INSERT INTO chat.stickers(org_id,id,name,url,mime,size,created_by_id) VALUES ('o1','s1','แมว','/a.png','image/png',1,'u1')`);
    const rows = await logged(`BEGIN; SELECT set_config('smartboss.actor','u1',true); DELETE FROM chat.stickers WHERE id='s1'; COMMIT`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ table_name: 'chat.stickers', op: 'DELETE', org_id: 'o1', actor_id: 'u1' });
    expect(rows[0]!.before).toMatchObject({ id: 's1', name: 'แมว' });
  });

  it('ลบห้องแชท: สมาชิกที่หายตามไม่ท่วมประวัติ · ถอดสมาชิกตรง ๆ บันทึก', async () => {
    await db.exec(`INSERT INTO chat.channels(id,org_id,type,name,created_by_id) VALUES ('c1','o1','group','ห้อง','u1');
      INSERT INTO chat.channel_members(channel_id,user_id,org_id) VALUES ('c1','u1','o1'),('c1','u2','o1'),('c1','u3','o1')`);
    expect((await logged(`DELETE FROM chat.channel_members WHERE user_id='u3'`)).map((r) => r.table_name)).toEqual(['chat.channel_members']);
    expect((await logged(`DELETE FROM chat.channels WHERE id='c1'`)).map((r) => r.table_name)).toEqual(['chat.channels']);
    expect(await all(`SELECT 1 FROM chat.channel_members`)).toEqual([]);
  });

  it('บันทึกเต็มพลาด: งานหลักสำเร็จ และเหลือแถวย่อ', async () => {
    await db.exec(`INSERT INTO chat.stickers(org_id,id,name,url,mime,size,created_by_id) VALUES ('o1','s2','หมา','/b.png','image/png',1,'u1');
      CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.before ? 'name' THEN RAISE EXCEPTION 'พัง'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER boom BEFORE INSERT ON core.data_changes FOR EACH ROW EXECUTE FUNCTION public.boom()`);
    const rows = await logged(`DELETE FROM chat.stickers WHERE id='s2'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.before).toEqual({ id: 's2' });
    expect(rows[0]!.after).toEqual({ _log_error: 'พัง' });
    expect(await all(`SELECT 1 FROM chat.stickers WHERE id='s2'`)).toEqual([]);
  });
});
