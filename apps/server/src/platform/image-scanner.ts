import { createConnection } from "node:net";
import type { ImageSettings } from "./config.ts";
import type { ImageScanner } from "./images.ts";

const TIMEOUT_MS = 15_000;
const CHUNK_BYTES = 64 * 1024;
const MAX_REPLY_LENGTH = 1024;

/** Without a scanner every upload is refused as temporarily unavailable. */
export const unavailableScanner: ImageScanner = async () => {
  throw new Error("No image scanner is configured");
};

/** The scanner that the settings name. */
export function scannerFor(settings: ImageSettings["scanner"]): ImageScanner {
  if (settings === "off") return async () => "clean";
  return settings === undefined ? unavailableScanner : createClamScanner(settings);
}

/**
 * Asks ClamAV over its INSTREAM protocol. Only a complete verdict counts;
 * anything else rejects, and the upload is refused. The daemon belongs on a
 * private network.
 */
export function createClamScanner(options: { host: string; port: number; timeoutMs?: number }): ImageScanner {
  return (bytes) =>
    new Promise((resolve, reject) => {
      const socket = createConnection({ host: options.host, port: options.port });
      const timeout = setTimeout(() => fail("Image scanning timed out"), options.timeoutMs ?? TIMEOUT_MS);
      let reply = "";

      function end() {
        clearTimeout(timeout);
        socket.destroy();
      }
      function fail(message: string) {
        end();
        reject(new Error(message));
      }

      socket.once("error", () => fail("The image scanner is unavailable"));
      socket.once("end", () => fail("The image scan is incomplete"));
      socket.on("data", (chunk) => {
        reply += chunk.toString("utf8");
        if (reply.length > MAX_REPLY_LENGTH) return fail("The image scanner sent an invalid answer");
        if (!reply.endsWith("\0")) return;
        if (reply === "stream: OK\0") {
          end();
          resolve("clean");
        } else if (/^stream: [^\r\n\0]+ FOUND\0$/.test(reply)) {
          end();
          resolve("infected");
        } else {
          fail("The image scanner refused the request");
        }
      });
      socket.once("connect", () => {
        socket.write("zINSTREAM\0");
        for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
          const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(chunk.length);
          socket.write(length);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
    });
}
