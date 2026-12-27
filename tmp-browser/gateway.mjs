import http from "node:http";
import { seal, unseal } from "../apps/web/lib/seal.ts";
const S = process.env.KEP_GATEWAY_SECRET;
http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost:3099");
  if (u.pathname !== "/") return res.writeHead(404).end();
  const r = unseal(u.searchParams.get("r"), "kep-tls-req", S);
  const a = seal({ v: 1, nonce: r.nonce, ok: true, name: "Anna Petrova Ivanova", tsp: "Test", serial: "PNOBG-1234567890" }, "kep-tls", S, 120000);
  res.writeHead(200, { "content-type": "text/html", "referrer-policy": "strict-origin" });
  res.end(`<title>gateway</title><form method=post action="http://localhost:3020/api/lawyer/kep-tls"><input type=hidden name=s value="${u.searchParams.get("s")}"><input type=hidden name=a value="${a}"><button id=go>go</button></form>`);
}).listen(3099);
