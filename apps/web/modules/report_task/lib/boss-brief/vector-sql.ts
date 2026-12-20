import "server-only";
import { prisma } from "@smartboss/database";

import type { Sql } from "./vector-store";

/** ตาราง search_vectors_pg อยู่นอก schema ของ Prisma (มีเฉพาะเครื่องที่ลง pgvector) จึงใช้คำสั่ง SQL ตรง */
export const prismaSql: Sql = (text, params) => prisma.$queryRawUnsafe(text, ...params);
