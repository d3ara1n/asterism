import { describe, expect, it } from "vitest";
import { decodeWireFrame, encodeWireFrame } from "./wire-frame.ts";
import { contentChunkSize } from "./content.ts";

describe("wire-frame binary codec", () => {
  it("round-trips plain JSON frames and nested Uint8Array payloads", () => {
    const chunk = new Uint8Array([0, 1, 2, 127, 128, 255]);
    const frame = {
      kind: "channels",
      frame: {
        type: "message",
        id: 7,
        data: { label: "pty", bytes: chunk, nested: [new Uint8Array(0), { raw: new Uint8Array([9, 8]) }] },
      },
    };
    const decoded = decodeWireFrame(encodeWireFrame(frame)) as typeof frame;
    expect(decoded).toEqual(frame);
    expect(decoded.frame.data.bytes).toBeInstanceOf(Uint8Array);
    expect(decoded.frame.data.nested[0]).toBeInstanceOf(Uint8Array);
  });

  it("round-trips 1 MiB content transfer chunks cleanly", () => {
    const data = new Uint8Array(contentChunkSize);
    for (let i = 0; i < data.length; i += 4096) data[i] = (i >> 12) & 0xff;
    const frame = {
      kind: "request",
      id: 42,
      service: "content",
      command: { type: "upload.write", scopeId: "a", uploadId: "b", offset: 0, data },
    };
    const decoded = decodeWireFrame(encodeWireFrame(frame)) as typeof frame;
    expect(decoded.command.data).toBeInstanceOf(Uint8Array);
    expect(decoded.command.data.byteLength).toBe(contentChunkSize);
    expect(decoded.command.data[4096]).toBe(1);
  });

  it("preserves literal objects that contain the internal sentinel key without collision", () => {
    const tricky = {
      literalNumber: { $ab: 0 },
      literalWithSibling: { $ab: 1, other: "keep" },
      nestedLiteral: { $ab: { $ab: 0 } },
      literalWithBinary: { $ab: new Uint8Array([4, 5, 6]) },
      actualBinary: new Uint8Array([7, 8]),
    };
    const decoded = decodeWireFrame(encodeWireFrame(tricky));
    expect(decoded).toEqual(tricky);
  });

  it("rejects truncated or corrupted wire frames", () => {
    const valid = encodeWireFrame({ ok: true, data: new Uint8Array([1, 2, 3, 4]) });
    expect(() => decodeWireFrame(valid.subarray(0, 4))).toThrow();
    expect(() => decodeWireFrame(valid.subarray(0, valid.byteLength - 1))).toThrow();
  });
});
