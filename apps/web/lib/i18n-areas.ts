/**
 * ข้อความแยกตามส่วนของระบบ (TOR แถว 95) สำหรับฝั่ง server และชุดทดสอบ — ห้าม import จากไฟล์ "use client"
 * (หน้าจอฝั่ง client ใช้ lib/area-tx/<ส่วน> ที่พาไปแค่ภาษาของส่วนนั้น)
 */
import adsPageEn from "../messages/ads-page.en.json";
import adsPageTh from "../messages/ads-page.th.json";
import adsUiEn from "../messages/ads-ui.en.json";
import adsUiTh from "../messages/ads-ui.th.json";
import boardEn from "../messages/board.en.json";
import boardTh from "../messages/board.th.json";
import calendarEn from "../messages/calendar.en.json";
import calendarTh from "../messages/calendar.th.json";
import chatEn from "../messages/chat.en.json";
import chatTh from "../messages/chat.th.json";
import commonEn from "../messages/common.en.json";
import commonTh from "../messages/common.th.json";
import filesPageEn from "../messages/files-page.en.json";
import filesPageTh from "../messages/files-page.th.json";
import filesEn from "../messages/files.en.json";
import filesTh from "../messages/files.th.json";
import hrPageEn from "../messages/hr-page.en.json";
import hrPageTh from "../messages/hr-page.th.json";
import hrUiEn from "../messages/hr-ui.en.json";
import hrUiTh from "../messages/hr-ui.th.json";
import officePageEn from "../messages/office-page.en.json";
import officePageTh from "../messages/office-page.th.json";
import payPageEn from "../messages/pay-page.en.json";
import payPageTh from "../messages/pay-page.th.json";
import payUiEn from "../messages/pay-ui.en.json";
import payUiTh from "../messages/pay-ui.th.json";
import projectsEn from "../messages/projects.en.json";
import projectsTh from "../messages/projects.th.json";
import reportFeedEn from "../messages/report-feed.en.json";
import reportFeedTh from "../messages/report-feed.th.json";
import reportPagesEn from "../messages/report-pages.en.json";
import reportPagesTh from "../messages/report-pages.th.json";
import reportSharedEn from "../messages/report-shared.en.json";
import reportSharedTh from "../messages/report-shared.th.json";
import shellEn from "../messages/shell.en.json";
import shellTh from "../messages/shell.th.json";
import taskUiEn from "../messages/task-ui.en.json";
import taskUiTh from "../messages/task-ui.th.json";
import feedUiEn from "../messages/feed-ui.en.json";
import feedUiTh from "../messages/feed-ui.th.json";
import moreUiEn from "../messages/more-ui.en.json";
import moreUiTh from "../messages/more-ui.th.json";
import officeUiEn from "../messages/office-ui.en.json";
import officeUiTh from "../messages/office-ui.th.json";
import pageShell2En from "../messages/page-shell2.en.json";
import pageShell2Th from "../messages/page-shell2.th.json";
import type { Locale } from "./i18n";

export const AREAS_TH = { ...adsPageTh, ...adsUiTh, ...boardTh, ...calendarTh, ...chatTh, ...commonTh, ...filesPageTh, ...filesTh, ...hrPageTh, ...hrUiTh, ...officePageTh, ...payPageTh, ...payUiTh, ...projectsTh, ...reportFeedTh, ...reportPagesTh, ...reportSharedTh, ...shellTh, ...taskUiTh, ...feedUiTh, ...moreUiTh, ...officeUiTh, ...pageShell2Th, };
export const AREAS_EN = { ...adsPageEn, ...adsUiEn, ...boardEn, ...calendarEn, ...chatEn, ...commonEn, ...filesPageEn, ...filesEn, ...hrPageEn, ...hrUiEn, ...officePageEn, ...payPageEn, ...payUiEn, ...projectsEn, ...reportFeedEn, ...reportPagesEn, ...reportSharedEn, ...shellEn, ...taskUiEn, ...feedUiEn, ...moreUiEn, ...officeUiEn, ...pageShell2En, };

export type AreaName = keyof typeof AREAS_TH;

export const areaMessages = (locale: Locale, area: AreaName): Record<string, string> => (locale === "en" ? AREAS_EN : AREAS_TH)[area];
