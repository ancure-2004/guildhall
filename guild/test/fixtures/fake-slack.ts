/**
 * Zero-dependency local Node HTTP + RFC-6455 WebSocket fake Slack server for Socket Mode tests.
 */
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** Recorded Slack Web API call. */
export interface FakeSlackApiCall {
  method: string;
  body: Record<string, unknown>;
}

/** Handle to a running fake Slack server. */
export interface FakeSlackServer {
  url: string;
  wsUrl: string;
  apiCalls: FakeSlackApiCall[];
  acks: string[];
  pushEnvelope: (envelope: Record<string, unknown>) => void;
  close: () => Promise<void>;
}

/** Read the full UTF-8 request body and parse JSON. */
async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

/** Encode a UTF-8 string as an unmasked RFC-6455 text frame. */
function encodeWsTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  if (len < 126) {
    const header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
    return Buffer.concat([header, payload]);
  }
  if (len < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x81;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([header, payload]);
}

/** Decode complete RFC-6455 frames from a buffer, returning decoded text payloads and remaining bytes. */
function decodeWsFrames(buf: Buffer): { texts: string[]; rest: Buffer } {
  const texts: string[] = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    const masked = (buf[offset + 1] & 0x80) !== 0;
    let payloadLen = buf[offset + 1] & 0x7f;
    let headerLen = 2;
    if (payloadLen === 126) {
      if (offset + 4 > buf.length) break;
      payloadLen = buf.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buf.length) break;
      payloadLen = Number(buf.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buf.length) break;
    const payloadStart = offset + headerLen + maskLen;
    const payload = Buffer.from(buf.subarray(payloadStart, payloadStart + payloadLen));
    if (masked) {
      const mask = buf.subarray(offset + headerLen, offset + headerLen + 4);
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i % 4];
      }
    }
    if (opcode === 0x01) {
      texts.push(payload.toString("utf8"));
    }
    offset += totalLen;
  }
  return { texts, rest: buf.subarray(offset) };
}

/** Start an ephemeral fake Slack HTTP + Socket Mode WebSocket server. */
export async function startFakeSlack(): Promise<FakeSlackServer> {
  const apiCalls: FakeSlackApiCall[] = [];
  const acks: string[] = [];
  const sockets = new Set<Duplex>();
  let messageSeq = 1;

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const path = (req.url ?? "/").split("?")[0];
      const method = path.replace(/^\/api\//, "").replace(/^\//, "");
      const body = req.method === "POST" ? await readJsonBody(req) : {};
      apiCalls.push({ method, body });

      res.setHeader("Content-Type", "application/json");
      if (method === "apps.connections.open") {
        const addr = server.address();
        const port = typeof addr === "object" && addr ? addr.port : 0;
        res.end(JSON.stringify({ ok: true, url: `ws://127.0.0.1:${port}/` }));
        return;
      }
      if (method === "chat.postMessage" || method === "chat.update") {
        const ts = typeof body.ts === "string" ? body.ts : `${1700000000 + messageSeq++}.000100`;
        const channel = typeof body.channel === "string" ? body.channel : "C_TEST";
        res.end(JSON.stringify({ ok: true, ts, channel }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: "unknown_method" }));
    })();
  });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex) => {
    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string") {
      socket.destroy();
      return;
    }
    const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    sockets.add(socket);
    let pending: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      const { texts, rest } = decodeWsFrames(pending);
      pending = rest;
      for (const text of texts) {
        try {
          const parsed = JSON.parse(text) as { envelope_id?: unknown };
          if (typeof parsed.envelope_id === "string") {
            acks.push(parsed.envelope_id);
          }
        } catch {
          continue;
        }
      }
    });
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => sockets.delete(socket));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const url = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/`;

  return {
    url,
    wsUrl,
    apiCalls,
    acks,
    pushEnvelope(envelope: Record<string, unknown>): void {
      const frame = encodeWsTextFrame(JSON.stringify(envelope));
      for (const socket of sockets) {
        socket.write(frame);
      }
    },
    async close(): Promise<void> {
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
