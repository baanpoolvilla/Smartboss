/**
 * S3 ปลอมในหน่วยความจำ สำหรับเทสต์และซ้อมย้ายไฟล์ — ไม่ใช้กับข้อมูลจริง
 *
 * ทำแค่ที่ระบบใช้ (PUT/GET/HEAD/DELETE/ListObjectsV2 แบบ path-style) และ **ไม่ตรวจลายเซ็น**
 * รู้แค่ว่ามีลายเซ็นมาหรือไม่ · rejectSse = เลียนแบบ R2 ที่ไม่รับ x-amz-server-side-encryption
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function startFakeS3({ rejectSse = false, pageSize = 1000 } = {}) {
  /** "<bucket>/<key>" → { body, type, meta, modified } */
  const objects = new Map();
  const requests = [];

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const url = new URL(req.url, "http://x");
    const [, bucket, ...rest] = url.pathname.split("/");
    const key = rest.map(decodeURIComponent).join("/");
    const id = `${bucket}/${key}`;
    requests.push({ method: req.method, bucket, key, headers: req.headers });

    const fail = (status, code) => {
      res.writeHead(status, { "content-type": "application/xml" });
      res.end(req.method === "HEAD" ? undefined : `<Error><Code>${code}</Code><Message>${code}</Message></Error>`);
    };
    res.setHeader("access-control-allow-origin", "*");
    if (!req.headers.authorization && !url.searchParams.has("X-Amz-Signature")) return fail(403, "AccessDenied");

    if (req.method === "PUT") {
      if (rejectSse && req.headers["x-amz-server-side-encryption"]) return fail(501, "NotImplemented");
      if (!key) return void res.writeHead(200).end(); // สร้างถัง
      const body = Buffer.concat(chunks);
      const meta = Object.fromEntries(Object.entries(req.headers).filter(([h]) => h.startsWith("x-amz-meta-")));
      objects.set(id, { body, type: req.headers["content-type"], meta, modified: new Date() });
      res.writeHead(200, { etag: `"${createHash("md5").update(body).digest("hex")}"` });
      return res.end();
    }
    if (req.method === "DELETE") {
      objects.delete(id);
      return void res.writeHead(204).end();
    }
    if (!key && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") ?? "";
      const after = url.searchParams.get("continuation-token") ?? "";
      const keys = [...objects.keys()]
        .filter((k) => k.startsWith(`${bucket}/${prefix}`))
        .map((k) => k.slice(bucket.length + 1))
        .filter((k) => k > after)
        .sort();
      const page = keys.slice(0, pageSize);
      const more = keys.length > page.length;
      const items = page.map((k) => {
        const o = objects.get(`${bucket}/${k}`);
        return `<Contents><Key>${xml(k)}</Key><Size>${o.body.length}</Size><ETag>&quot;${createHash("md5").update(o.body).digest("hex")}&quot;</ETag><LastModified>${o.modified.toISOString()}</LastModified></Contents>`;
      });
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(
        `<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${xml(page.at(-1))}</NextContinuationToken>` : ""}${items.join("")}</ListBucketResult>`
      );
    }
    const o = objects.get(id);
    if (!o) return fail(404, "NoSuchKey");
    res.writeHead(200, {
      "content-type": o.type ?? "application/octet-stream",
      "content-length": o.body.length,
      etag: `"${createHash("md5").update(o.body).digest("hex")}"`,
      "last-modified": o.modified.toUTCString(),
      ...o.meta,
    });
    res.end(req.method === "HEAD" ? undefined : o.body);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    objects,
    requests,
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))),
  };
}
