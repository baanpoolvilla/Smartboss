import test from "node:test";
import assert from "node:assert/strict";
import { emailFromIdToken, googleAuthUrl, googleConfig, publicOrigin } from "../../lib/google-oauth";

const token = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const good = { iss: "https://accounts.google.com", aud: "cid", exp: 2_000, email_verified: true, email: "A@B.com" };

test("google: ปิดเมื่อไม่ตั้งค่า และสร้างลิงก์พร้อม state", () => {
  assert.equal(googleConfig({ GOOGLE_CLIENT_ID: "a" }), null);
  const url = new URL(googleAuthUrl({ clientId: "cid", clientSecret: "s" }, "https://x/api/auth/google/callback", "st"));
  assert.equal(url.searchParams.get("state"), "st");
  assert.equal(url.searchParams.get("redirect_uri"), "https://x/api/auth/google/callback");
  assert.equal(publicOrigin(new Headers({ "x-forwarded-host": "app.example.com", "x-forwarded-proto": "https" }), "http://z"), "https://app.example.com");
});

test("google: รับเฉพาะ token ที่ผู้ออก ผู้รับ อายุ และอีเมลยืนยันแล้วถูกต้อง", () => {
  assert.equal(emailFromIdToken(token(good), "cid", 1_000_000), "a@b.com");
  for (const bad of [{ iss: "https://evil" }, { aud: "other" }, { exp: 1 }, { email_verified: false }]) {
    assert.equal(emailFromIdToken(token({ ...good, ...bad }), "cid", 1_000_000), null);
  }
  assert.equal(emailFromIdToken("junk", "cid"), null);
});
