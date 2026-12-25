/** หน้าจอเป็นภาษาอังกฤษอยู่ไหม — คำอังกฤษของจุดที่ชี้ใช้เฉพาะตอนนั้น หน้าไทยจับแบบเดิมทุกอย่าง */
export const pageIsEnglish = () => document.documentElement.lang === "en";

/** ป้ายปุ่มอังกฤษสั้น ๆ ต้องตรงทั้งคำ — "Import" ต้องไม่ไปจับ "Important" */
export const hasWords = (label: string, words: string) => new RegExp(`(^|[^A-Za-z])${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z])`).test(label);
