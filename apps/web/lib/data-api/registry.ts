import type { OrgSession } from "@smartboss/auth";

import { maintenanceLoaders } from "@/modules/maintenance/data/page-loaders";
import { requestsLoaders } from "@/modules/requests/data/page-loaders";

/** ทะเบียนข้อมูลของหน้าเว็บ — ทุกตัวตรวจสิทธิ์ในตัวเอง (TOR แถว 8, 63, 69) */
export const loaders = { ...maintenanceLoaders, ...requestsLoaders } satisfies Record<string, (session: OrgSession, params: Record<string, string | undefined>) => Promise<unknown>>;

export type Loaders = typeof loaders;
