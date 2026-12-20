import { z } from 'zod';

export const API_BASE_PATH = '/api/workforce/v1';

/** UUID ทุกตัวในระบบเป็น v7 แต่ validate เป็น uuid ทั่วไปเพื่อไม่ปฏิเสธ id ที่ import มา */
export const uuidSchema = z.guid();

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

export const isoDateTimeSchema = z.string().datetime({ offset: true });

/**
 * เงินเดินทางเป็น string เสมอ (spec §13, ADR-0007)
 * ปฏิเสธ number ตั้งแต่ชั้น validation เพื่อไม่ให้ค่าที่เสียความแม่นยำแล้วหลุดเข้าระบบ
 */
export const moneySchema = z
  .string()
  .regex(/^-?\d{1,15}(\.\d{1,4})?$/, 'expected decimal string with at most 4 decimal places');

export const rateSchema = z
  .string()
  .regex(/^-?\d{1,9}(\.\d{1,6})?$/, 'expected decimal string with at most 6 decimal places');

export const currencySchema = z.string().length(3).toUpperCase();

export const timeZoneSchema = z.string().min(1).max(64);

export const cursorPaginationSchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type CursorPagination = z.infer<typeof cursorPaginationSchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    next_cursor: z.string().nullable(),
  });
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

/** RFC 9457 problem details — error shape เดียวทั้งระบบ (spec §13) */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  code: z.string(),
  request_id: z.string().optional(),
  errors: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

export const effectivePeriodSchema = z.object({
  effective_from: isoDateSchema,
  effective_to: isoDateSchema.nullable().default(null),
});

export const auditFieldsSchema = z.object({
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
  version: z.number().int(),
});

export const statusSchema = z.enum(['ACTIVE', 'INACTIVE']);

type WithoutDefault<T> = T extends z.ZodDefault<infer Inner> ? Inner : T;

/**
 * `.partial()` สำหรับคำขอแก้ไข — ช่องที่ไม่ได้ส่งมาต้องไม่ถูกเติมค่าเริ่มต้น
 * zod 4 เติม default ให้แม้ครอบด้วย optional ⇒ ใช้ `.partial()` ตรง ๆ จะเขียนทับข้อมูลเดิมด้วยค่าว่าง
 * ⚠ schema แก้ไขตัวใหม่ทุกตัวต้องใช้ฟังก์ชันนี้
 */
export function partialForUpdate<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [key, ((field instanceof z.ZodDefault ? field.unwrap() : field) as z.ZodType).optional()]),
  );
  return z.object(shape as unknown as { [K in keyof S]: z.ZodOptional<WithoutDefault<S[K]> & z.core.$ZodType> });
}
