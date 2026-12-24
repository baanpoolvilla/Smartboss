import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { parseThemePref, SYSTEM_THEME_SCRIPT, THEME_COLOR, THEME_COOKIE } from "@/lib/theme";
import { FileLinkInterceptor } from "@/components/file-preview/file-link-interceptor";
import { I18nProvider } from "@/components/i18n-provider";
import { clientMessagesFor, LOCALE_COOKIE, resolveLocale } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smartboss",
  description: "Smartboss — ระบบบริหารจัดการภายในองค์กร",
  // เว็บแอป: เพิ่มลงหน้าจอหลักบน iPhone แล้วเปิดเต็มจอ — manifest เป็น route แยกตามเครื่อง (app/manifest.webmanifest/route.ts)
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "SmartBoss", statusBarStyle: "default" },
  icons: { icon: [{ url: "/favicon-64-v6.png", sizes: "64x64", type: "image/png" }, { url: "/icon-v6.png", sizes: "192x192", type: "image/png" }], apple: "/apple-touch-icon-v6.png" },
};

// ไม่ใส่ viewport-fit=cover — เมนูล่างของ Shell ยังไม่ได้เว้นขอบ home indicator ของ iPhone
// interactiveWidget: Android Chrome ย่อหน้าเว็บตามคีย์บอร์ด — ไม่งั้นช่องพิมพ์ที่อยู่ล่างจอ (แชท/ฟอร์ม) โดนคีย์บอร์ดบัง
export async function generateViewport(): Promise<Viewport> {
  const pref = parseThemePref((await cookies()).get(THEME_COOKIE)?.value);
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: pref === "dark" ? THEME_COLOR.dark : THEME_COLOR.light,
    interactiveWidget: "resizes-content",
  };
}

const SCHEMA_ORG = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "SmartBoss",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description: "ระบบบริหารจัดการภายในองค์กร",
});

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // ธีมหน้าจอ (lib/theme.ts) — ตั้งตั้งแต่ HTML แรก ไม่กระพริบ · ไม่เคยเลือก = สว่างแบบเดิม
  const pref = parseThemePref((await cookies()).get(THEME_COOKIE)?.value);
  const dark = pref === "dark";
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <html lang={locale} data-theme-pref={pref} data-theme={dark ? "dark" : "light"} className={dark ? "dark" : undefined} suppressHydrationWarning>
      {pref === "system" && (
        <head>
          <script dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }} />
        </head>
      )}
      {/* spellcheck สืบทอดลงทุกช่องพิมพ์ — ปิดที่ body ที่เดียว ไม่มีเส้นแดงใต้คำไทย/ชื่อคนอีก */}
      <body spellCheck={false}>
        {/* Schema.org ทุกหน้า (TOR แถว 59) — บอกแค่ว่าเป็นระบบอะไร ไม่มีข้อมูลบริษัทหรือผู้ใช้ */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SCHEMA_ORG }} />
        <I18nProvider locale={locale} messages={clientMessagesFor(locale)} timeZone="Asia/Bangkok">
          {children}
          {/* ลิงก์ไฟล์ทุกที่เปิดในหน้าดูไฟล์ แทนการเปิดแท็บใหม่ (components/file-preview) · ต้องอยู่ในตัวจ่ายคำแปล ไม่งั้นทุกหน้าเป็น 500 */}
          <FileLinkInterceptor />
        </I18nProvider>
      </body>
    </html>
  );
}
