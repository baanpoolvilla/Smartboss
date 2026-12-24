import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockedAddressError, assertPublicUrl, fetchPublicText, fetchPublicUrl } from "./ssrf-guard";

const redirect = (to: string, status = 302) => new Response(null, { status, headers: { location: to } });
function stubFetch(...replies: Response[]) {
  const f = vi.fn(async (_url: string, _init?: RequestInit) => replies.shift()!);
  vi.stubGlobal("fetch", f);
  return f;
}
afterEach(() => vi.unstubAllGlobals());

describe("fetchPublicUrl", () => {
  it("ไม่ตาม redirect ไปที่อยู่ภายใน", async () => {
    const f = stubFetch(redirect("https://169.254.169.254/latest/meta-data"));
    await expect(fetchPublicUrl("https://8.8.8.8/a.ics")).rejects.toBeInstanceOf(BlockedAddressError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("ไม่ตาม redirect ที่ลดเป็น http", async () => {
    stubFetch(redirect("http://8.8.4.4/a.ics"));
    await expect(fetchPublicUrl("https://8.8.8.8/a.ics")).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it("redirect ไปที่สาธารณะยังใช้ได้ (ปฏิทินหลายเจ้าส่งต่อแบบนี้)", async () => {
    stubFetch(redirect("https://8.8.4.4/b.ics"), new Response("BEGIN:VCALENDAR"));
    expect(await fetchPublicText("https://8.8.8.8/a.ics")).toBe("BEGIN:VCALENDAR");
  });

  it("307 ส่ง POST เดิม · 302 เปลี่ยนเป็น GET เหมือน fetch", async () => {
    const f = stubFetch(redirect("/x", 307), redirect("/y", 302), new Response("ok"));
    await fetchPublicUrl("http://8.8.8.8/hook", { method: "POST", body: "{}" }, { allowHttp: true });
    expect(f.mock.calls.map(([u, i]) => [u, i?.method])).toEqual([
      ["http://8.8.8.8/hook", "POST"],
      ["http://8.8.8.8/x", "POST"],
      ["http://8.8.8.8/y", "GET"],
    ]);
  });
});

describe("assertPublicUrl", () => {
  it.each(["http://localhost/", "http://127.0.0.1:9000/", "http://[::]/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[64:ff9b::7f00:1]/", "http://0x7f.1/", "file:///etc/passwd"])(
    "ปฏิเสธ %s",
    async (url) => {
      await expect(assertPublicUrl(url, { allowHttp: true })).rejects.toThrow();
    }
  );
});
