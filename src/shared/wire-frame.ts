/**
 * Binary envelope codec for transporting RendererFrame/RuntimeFrame payloads across WebSocket.
 * Preserves arbitrary JSON trees and nested Uint8Array chunks (1 MiB content transfer blocks, ChannelValue bytes)
 * without base64 expansion or sentinel key collisions.
 *
 * Wire layout (big-endian):
 *   [headerLength: u32][blobCount: u32][blobLength_0: u32]...[blobLength_n-1: u32][utf8 JSON header][blob_0]...[blob_n-1]
 */
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const tag = "$ab";
const maxBlobCount = 65_536;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function packValue(value: unknown, blobs: Uint8Array[]): unknown {
  if (value instanceof Uint8Array) {
    const index = blobs.length;
    blobs.push(value);
    return { [tag]: index };
  }
  if (Array.isArray(value)) return value.map(item => packValue(item, blobs));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = packValue(item, blobs);
    }
    return Object.hasOwn(out, tag) ? { [tag]: out } : out;
  }
  return value;
}

function unpackValue(value: unknown, blobs: readonly Uint8Array[]): unknown {
  if (Array.isArray(value)) return value.map(item => unpackValue(item, blobs));
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === tag) {
      const inner = value[tag];
      if (typeof inner === "number") {
        if (!Number.isInteger(inner) || inner < 0 || inner >= blobs.length) {
          throw new Error(`Invalid binary slot index: ${inner}.`);
        }
        return blobs[inner]!;
      }
      if (isPlainObject(inner)) {
        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(inner)) out[key] = unpackValue(item, blobs);
        return out;
      }
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = unpackValue(item, blobs);
    return out;
  }
  return value;
}

export function encodeWireFrame(value: unknown): Uint8Array<ArrayBuffer> {
  const blobs: Uint8Array[] = [];
  const packed = packValue(value, blobs);
  const header = encoder.encode(JSON.stringify(packed));
  let blobTotal = 0;
  for (const blob of blobs) blobTotal += blob.byteLength;
  const metaSize = 8 + blobs.length * 4;
  const buffer = new Uint8Array(metaSize + header.byteLength + blobTotal);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  view.setUint32(0, header.byteLength, false);
  view.setUint32(4, blobs.length, false);
  for (let i = 0; i < blobs.length; i++) view.setUint32(8 + i * 4, blobs[i]!.byteLength, false);
  buffer.set(header, metaSize);
  let offset = metaSize + header.byteLength;
  for (const blob of blobs) {
    buffer.set(blob, offset);
    offset += blob.byteLength;
  }
  return buffer;
}

export function decodeWireFrame(raw: Uint8Array | ArrayBuffer): unknown {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < 8) throw new Error("Wire frame is truncated.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(0, false);
  const blobCount = view.getUint32(4, false);
  if (blobCount > maxBlobCount) throw new Error("Wire frame exceeds blob count limit.");
  const metaSize = 8 + blobCount * 4;
  if (bytes.byteLength < metaSize + headerLength) throw new Error("Wire frame header is truncated.");
  const blobLengths: number[] = [];
  let blobTotal = 0;
  for (let i = 0; i < blobCount; i++) {
    const len = view.getUint32(8 + i * 4, false);
    blobLengths.push(len);
    blobTotal += len;
  }
  if (bytes.byteLength !== metaSize + headerLength + blobTotal) {
    throw new Error("Wire frame byte length does not match declared payload lengths.");
  }
  const header = JSON.parse(decoder.decode(bytes.subarray(metaSize, metaSize + headerLength)));
  const blobs: Uint8Array[] = [];
  let offset = metaSize + headerLength;
  for (const len of blobLengths) {
    // Copy each blob into a plain Uint8Array (not a Node Buffer view) so retaining one chunk does not pin the frame buffer.
    blobs.push(new Uint8Array(bytes.subarray(offset, offset + len)));
    offset += len;
  }
  return unpackValue(header, blobs);
}
