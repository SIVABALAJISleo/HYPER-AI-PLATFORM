import http from "node:http";

const PORT = Number(process.env.PORT || 4000);
const SECRET = process.env.HYPER_WORKER_SECRET || "";

const server = http.createServer((req, res) => {
  if (req.url === "/health" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "hyper-oci-worker" }));
    return;
  }

  if (SECRET && req.headers["x-hyper-worker-secret"] !== SECRET) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ ok: true, status: "ready" }));
});

server.listen(PORT, () => {
  console.log(`HYPER OCI Worker listening on :${PORT}`);
});
