import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import serveStatic from "serve-static";
import { slicesMiddleware } from "./slices.ts";

const assets = fileURLToPath(new URL("./web/", import.meta.url));
const index = readFileSync(path.join(assets, "index.html"));
const serve = serveStatic(assets);
const [flag, value, ...rest] = process.argv.slice(2);
const port = flag === undefined ? 4173 : Number(value);

if (
  (flag !== undefined && flag !== "--port") ||
  rest.length ||
  !Number.isInteger(port) ||
  port < 0 ||
  port > 65535
) {
  throw new Error("Использование: symboltrail ui [--port <порт>]");
}

const server = createServer((req, res) => {
  slicesMiddleware(
    req,
    res,
    () => {
      serve(
        req,
        res,
        (error) => {
          const pathname = (req.url ?? "").split("?", 1)[0];

          const page =
            pathname === "/" ||
            pathname === "/find" ||
            pathname.startsWith("/w/");

          if (error || req.method !== "GET" || !page) {
            res.writeHead(error ? 500 : 404).end();

            return;
          }

          res
            .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
            .end(index);
        },
      );
    },
  );
});

server.listen(
  port,
  "127.0.0.1",
  () => {
    console.log(`SymbolTrail UI: http://127.0.0.1:${server.address().port}`);
  },
);
