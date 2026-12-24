/**
 * ไฟล์ .html ที่ผู้ใช้อัปโหลด เมื่อเก็บบนดิสก์จะเปิดบนโดเมนเดียวกับแอป (เซิร์ฟเวอร์จริงเปิดจากโดเมนไฟล์แยก)
 * sandbox ไม่มี allow-same-origin = สคริปต์ในไฟล์รันได้ แต่ใช้คุกกี้/API ในนามคนเปิดไม่ได้
 */
export function htmlFileHeaders(contentType: string): Record<string, string> {
  return /^(text\/html|application\/xhtml\+xml|image\/svg\+xml)/i.test(contentType)
    ? { "Content-Security-Policy": "sandbox allow-scripts allow-popups allow-forms allow-modals" }
    : {};
}
