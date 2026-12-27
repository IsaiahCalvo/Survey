// Stands in front of the app's bundler (8082) and answers on its usual port
// (8081). The bundler builds the whole app again for every request, a minute or
// more on GitHub's Mac, and Expo Go gives up before that. Here each file is
// built once and handed out from memory after.
import http from "node:http";

const PORT = 8081;
const BUNDLER_PORT = 8082;
const kept = new Map();

const ask = (req) =>
  new Promise((resolve, reject) => {
    const headers = { ...req.headers };
    delete headers["accept-encoding"];
    http
      .request({ host: "127.0.0.1", port: BUNDLER_PORT, method: req.method, path: req.url, headers }, (res) => {
        const parts = [];
        res.on("data", (part) => parts.push(part));
        res.on("error", reject);
        res.on("end", () => {
          let body = Buffer.concat(parts);
          // The app's description names the bundler's own port.
          if (body.length < 1_000_000 && /json|multipart/.test(res.headers["content-type"] ?? "")) {
            body = Buffer.from(body.toString("utf8").replaceAll(`:${BUNDLER_PORT}`, `:${PORT}`));
          }
          const { "transfer-encoding": _, connection: __, ...rest } = res.headers;
          resolve({ status: res.statusCode, headers: { ...rest, "content-length": body.length }, body });
        });
      })
      .on("error", reject)
      .end();
  });

http
  .createServer(async (req, res) => {
    const key = [req.method, req.url, req.headers.accept, req.headers["expo-platform"]].join(" ");
    try {
      if (!kept.has(key)) kept.set(key, ask(req));
      const answer = await kept.get(key);
      if (answer.status !== 200 || req.url === "/status") kept.delete(key);
      res.writeHead(answer.status, answer.headers);
      res.end(answer.body);
    } catch (error) {
      kept.delete(key);
      res.writeHead(502);
      res.end(String(error));
    }
  })
  .listen(PORT, "127.0.0.1");
