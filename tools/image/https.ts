/**
 * HTTPS in front of a server on this machine, as the edge of a host does it:
 *
 *   node tools/image/https.ts 3443 http://127.0.0.1:3000
 *
 * The certificate is made up on the spot, so only tests can use this.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [port, behind] = process.argv.slice(2);
if (port === undefined || behind === undefined) throw new Error("Name a port and the server behind it.");

const folder = mkdtempSync(join(tmpdir(), "sweetroll-https-"));
const files = { key: join(folder, "key.pem"), cert: join(folder, "cert.pem") };
execFileSync(
  "openssl",
  [
    ...["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2"],
    ...["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"],
    ...["-keyout", files.key, "-out", files.cert],
  ],
  { stdio: "ignore" },
);
const pair = { key: readFileSync(files.key), cert: readFileSync(files.cert) };
rmSync(folder, { recursive: true });

createServer(pair, (incoming, outgoing) => {
  const { url: path, method, headers } = incoming;
  const onward = request(new URL(path ?? "/", behind), {
    method,
    headers: { "x-forwarded-for": "127.0.0.1", ...headers, "x-forwarded-proto": "https" },
  });
  onward.on("response", (answer) => {
    outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
    // Sent on as it comes: some answers are streams that stay open.
    outgoing.flushHeaders();
    answer.pipe(outgoing);
  });
  onward.on("error", () => (outgoing.headersSent ? outgoing.destroy() : outgoing.writeHead(502).end()));
  outgoing.on("close", () => onward.destroy());
  incoming.pipe(onward);
}).listen(Number(port), "localhost", () => console.log(`https://localhost:${port} → ${behind}`));
