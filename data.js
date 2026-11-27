// Vercel Serverless Function: lưu toàn bộ dữ liệu app dưới dạng 1 key trong Upstash Redis.
// Biến môi trường cần có: APP_PASSWORD, và cặp URL/TOKEN do Upstash Redis tự thêm vào dự án.
const crypto = require("crypto");

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "app-state";

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error("redis " + r.status);
  return (await r.json()).result;
}

function authed(req) {
  let given = "";
  try { given = decodeURIComponent(String(req.headers["x-passcode"] || "")); } catch (e) {}
  const a = Buffer.from(given);
  const b = Buffer.from(process.env.APP_PASSWORD || "");
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!authed(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const raw = await redis(["GET", KEY]);
    const cur = raw ? JSON.parse(raw) : { rev: 0, data: null };

    if (req.method === "GET") return res.status(200).json(cur);

    if (req.method === "PUT") {
      const { baseRev, data } = req.body || {};
      if (!data || typeof data !== "object") return res.status(400).json({ error: "bad data" });
      // Dữ liệu trên server đã mới hơn bản client đang giữ: trả về để client gộp rồi gửi lại
      if (baseRev !== cur.rev) return res.status(409).json(cur);
      const next = { rev: cur.rev + 1, data };
      await redis(["SET", KEY, JSON.stringify(next)]);
      return res.status(200).json({ rev: next.rev });
    }

    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ error: "method not allowed" });
  } catch (e) {
    return res.status(500).json({ error: "server error" });
  }
};
