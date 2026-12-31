import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createClamScanner, scannerFor } from "./image-scanner.ts";

// A stand-in for the ClamAV daemon: it reads one INSTREAM request and then
// does what the test says.

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

/** Joins the chunks of a complete request; `undefined` while more is to come. */
function streamed(received: Buffer): Buffer | undefined {
  let offset = "zINSTREAM\0".length;
  const chunks: Buffer[] = [];
  while (received.length >= offset + 4) {
    const length = received.readUInt32BE(offset);
    if (length === 0) return Buffer.concat(chunks);
    chunks.push(received.subarray(offset + 4, offset + 4 + length));
    offset += 4 + length;
  }
  return undefined;
}

async function daemon(answer: (socket: Socket, body: Buffer) => void) {
  server = createServer((socket) => {
    let received: Buffer = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      received = Buffer.concat([received, chunk]);
      const body = streamed(received);
      if (body !== undefined) answer(socket, body);
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return createClamScanner({ host: "127.0.0.1", port, timeoutMs: 300 });
}

describe("the ClamAV scanner", () => {
  it("streams the whole file and reads the verdict", async () => {
    const file = Buffer.alloc(150_000, 7);
    let seen: Buffer = Buffer.alloc(0);
    const scan = await daemon((socket, body) => {
      seen = body;
      // The verdict may arrive in pieces.
      socket.write("stream: ");
      setTimeout(() => socket.write("OK\0"), 10);
    });
    expect(await scan(file)).toBe("clean");
    expect(seen.equals(file)).toBe(true);
  });

  it("reports what it finds", async () => {
    const scan = await daemon((socket) => socket.write("stream: Eicar-Test-Signature FOUND\0"));
    expect(await scan(Buffer.from("x"))).toBe("infected");
  });

  it.each([
    ["an error", (socket: Socket) => socket.write("INSTREAM size limit exceeded. ERROR\0")],
    ["a hang-up", (socket: Socket) => socket.end("stream: OK")],
    ["no answer", () => {}],
    ["endless output", (socket: Socket) => socket.write("a".repeat(5000))],
  ])("fails on %s", async (_name, answer) => {
    const scan = await daemon(answer);
    await expect(scan(Buffer.from("x"))).rejects.toThrow();
  });

  it("fails when nothing listens or no scanner is configured", async () => {
    await expect(createClamScanner({ host: "127.0.0.1", port: 1 })(Buffer.from("x"))).rejects.toThrow();
    await expect(scannerFor(undefined)(Buffer.from("x"))).rejects.toThrow(/configured/);
    expect(await scannerFor("off")(Buffer.from("x"))).toBe("clean");
  });
});
