import type { OrgSession } from "@smartboss/auth";

import { decode } from "./codec";
import { calls, type Calls } from "./calls";
import { authCalls } from "./more-calls";

import { maintenanceLoaders } from "@/modules/maintenance/data/page-loaders";
import { requestsLoaders } from "@/modules/requests/data/page-loaders";
import { salaryLoaders } from "@/modules/salary/data/page-loaders";
import { adminLoaders } from "@/modules/admin/data/page-loaders";
import { hrLoaders } from "@/modules/hr/data/page-loaders";
import { accountLoaders } from "@/modules/account/data/page-loaders";
import { companyFilesLoaders } from "@/modules/company-files/data/page-loaders";
import { welcomeLoaders } from "@/modules/welcome/data/page-loaders";
import { adsLoaders } from "@/modules/ads/data/page-loaders";
import { publicLoaders } from "@/modules/public/data/page-loaders";
import { approvalsLoaders } from "@/modules/approvals/data/page-loaders";
import { setupLoaders } from "@/app/(shell)/start/setup-data";
import { dailyWorkerLoaders } from "@/modules/daily_worker/data/page-loaders";
import { providerLoaders } from "@/modules/provider/data/page-loaders";
import { helpLoaders } from "@/modules/help/data/page-loaders";

type Params = Record<string, string | undefined>;

/** call.<ชื่อ> = ฟังก์ชันอ่านข้อมูลทีละตัวใน calls.ts (อาร์กิวเมนต์ส่งมาเข้ารหัสใน params.args) */
const callLoaders = Object.fromEntries(
  Object.entries(calls).map(([name, fn]) => [`call.${name}`, (session: OrgSession, params: Params) => (fn as (s: OrgSession, ...a: unknown[]) => Promise<unknown>)(session, ...decode<unknown[]>(params.args ?? "[]"))]),
) as { [K in keyof Calls as `call.${K & string}`]: (session: OrgSession, params: Params) => ReturnType<Calls[K]> };

const authLoaders = Object.fromEntries(
  Object.entries(authCalls).map(([name, fn]) => [`account.call.${name}`, (session: OrgSession, params: Params) => (fn as (s: OrgSession, ...a: unknown[]) => Promise<unknown>)(session, ...decode<unknown[]>(params.args ?? "[]"))]),
) as unknown as { [K in keyof typeof authCalls as `account.call.${K & string}`]: (session: OrgSession, params: Params) => ReturnType<(typeof authCalls)[K]> };

/** ทะเบียนข้อมูลของหน้าเว็บ — ทุกตัวตรวจสิทธิ์ในตัวเอง (TOR แถว 8, 63, 69) */
export const loaders = { ...maintenanceLoaders, ...requestsLoaders, ...salaryLoaders, ...dailyWorkerLoaders, ...adminLoaders, ...providerLoaders, ...helpLoaders, ...hrLoaders, ...publicLoaders, ...approvalsLoaders, ...adsLoaders, ...accountLoaders, ...companyFilesLoaders, ...welcomeLoaders, ...setupLoaders, ...callLoaders, ...authLoaders } satisfies Record<string, (session: OrgSession, params: Record<string, string | undefined>) => Promise<unknown>>;

export type Loaders = typeof loaders;
