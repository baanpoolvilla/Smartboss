/** พจนานุกรมที่หน้าจอฝั่ง client ใช้ (ภาษาเดียว) — ตัด people.page ออก เพราะใช้แค่ฝั่ง server */
import base from "../messages/th.json";
import more from "../messages/th-more.json";
import people from "../messages/people.th.json";

export const clientMessages = { ...base, ...more, ...people, people: { ui: people.people.ui }, maint: { ...base.maint, ...more.maint } };
