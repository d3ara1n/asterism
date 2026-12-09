import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  embedAppImageUpdateInfo,
  finalizeAppImageUpdateMetadata,
  readAppImageUpdateInfo,
} from "./appimage-update-info.ts";

const temporaryDirectories: string[] = [];

function createTempDir(): string {
  const directory = mkdtempSync(join(tmpdir(), "asterism-appimage-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

interface SyntheticAppImageOptions {
  readonly is64: boolean;
  readonly updateSectionSize?: number;
  readonly initialUpdateBytes?: Buffer;
  readonly includeUpdateSection?: boolean;
  readonly includeType2Magic?: boolean;
  readonly trailingPayload?: Buffer;
}

/** Build a minimal valid ELF32/ELF64 Type 2 AppImage binary with an optional `.upd_info` section and trailing payload. */
function buildSyntheticAppImage(options: SyntheticAppImageOptions): { buffer: Buffer; updateSectionOffset: number } {
  const is64 = options.is64;
  const headerSize = is64 ? 64 : 52;
  const shentsize = is64 ? 64 : 40;
  const includeUpdateSection = options.includeUpdateSection ?? true;
  const updateSize = options.updateSectionSize ?? 128;

  const names = includeUpdateSection ? ["", ".shstrtab", ".upd_info"] : ["", ".shstrtab"];
  const nameOffsets: number[] = [];
  const strtabParts: Buffer[] = [];
  let cursor = 0;
  for (const name of names) {
    nameOffsets.push(cursor);
    const encoded = Buffer.from(`${name}\0`, "utf8");
    strtabParts.push(encoded);
    cursor += encoded.length;
  }
  const strtab = Buffer.concat(strtabParts);

  const strtabOffset = headerSize;
  const updateOffset = strtabOffset + strtab.length;
  const updateData = Buffer.alloc(includeUpdateSection ? updateSize : 0);
  if (includeUpdateSection && options.initialUpdateBytes) {
    options.initialUpdateBytes.copy(updateData);
  }
  const shoff = updateOffset + updateData.length;
  const shnum = names.length;
  const table = Buffer.alloc(shnum * shentsize);

  const writeSectionHeader = (index: number, nameOffset: number, offset: number, size: number) => {
    const base = index * shentsize;
    table.writeUInt32LE(nameOffset, base);
    if (is64) {
      table.writeBigUInt64LE(BigInt(offset), base + 24);
      table.writeBigUInt64LE(BigInt(size), base + 32);
    } else {
      table.writeUInt32LE(offset, base + 16);
      table.writeUInt32LE(size, base + 20);
    }
  };

  writeSectionHeader(0, nameOffsets[0], 0, 0);
  writeSectionHeader(1, nameOffsets[1], strtabOffset, strtab.length);
  if (includeUpdateSection) writeSectionHeader(2, nameOffsets[2], updateOffset, updateData.length);

  const header = Buffer.alloc(headerSize);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]).copy(header, 0);
  header[4] = is64 ? 2 : 1;
  header[5] = 1; // little-endian
  header[6] = 1; // ELF version
  if (options.includeType2Magic ?? true) {
    Buffer.from([0x41, 0x49, 0x02]).copy(header, 8);
  }
  if (is64) {
    header.writeBigUInt64LE(BigInt(shoff), 40);
    header.writeUInt16LE(shentsize, 58);
    header.writeUInt16LE(shnum, 60);
    header.writeUInt16LE(1, 62);
  } else {
    header.writeUInt32LE(shoff, 32);
    header.writeUInt16LE(shentsize, 46);
    header.writeUInt16LE(shnum, 48);
    header.writeUInt16LE(1, 50);
  }

  const trailing = options.trailingPayload ?? Buffer.from("hsqs-fake-squashfs-and-blockmap-footer");
  return {
    buffer: Buffer.concat([header, strtab, updateData, table, trailing]),
    updateSectionOffset: updateOffset,
  };
}

describe("appimage-update-info", () => {
  it.each([
    { label: "ELF64", is64: true },
    { label: "ELF32", is64: false },
  ])("embeds .upd_info in place for $label without altering surrounding or trailing payload bytes", async ({ is64 }) => {
    const directory = createTempDir();
    const filePath = join(directory, "Asterism-linux-x86_64.AppImage");
    const trailingPayload = Buffer.from("hsqs-squashfs-payload-0123456789abcdef");
    const { buffer: original, updateSectionOffset } = buildSyntheticAppImage({
      is64,
      updateSectionSize: 128,
      trailingPayload,
    });
    writeFileSync(filePath, original);

    const updateString = "gh-releases-zsync|d3ara1n|asterism|latest|Asterism-linux-x86_64.AppImage.zsync";
    await embedAppImageUpdateInfo(filePath, updateString);

    const patched = readFileSync(filePath);
    expect(patched.length).toBe(original.length);
    expect(await readAppImageUpdateInfo(filePath)).toBe(updateString);
    // Bytes before and after `.upd_info` (including section headers and trailing SquashFS) must remain untouched.
    expect(patched.subarray(0, updateSectionOffset).equals(original.subarray(0, updateSectionOffset))).toBe(true);
    expect(patched.subarray(updateSectionOffset + 128).equals(original.subarray(updateSectionOffset + 128))).toBe(true);
  });

  it("zero-pads remaining .upd_info bytes when overwriting a longer value", async () => {
    const directory = createTempDir();
    const filePath = join(directory, "Asterism-linux-x86_64.AppImage");
    const { buffer, updateSectionOffset } = buildSyntheticAppImage({
      is64: true,
      updateSectionSize: 64,
      initialUpdateBytes: Buffer.alloc(64, 0x58), // filled with 'X'
    });
    writeFileSync(filePath, buffer);

    await embedAppImageUpdateInfo(filePath, "zsync|https://example.invalid/app.zsync");

    const patched = readFileSync(filePath);
    const sectionBytes = patched.subarray(updateSectionOffset, updateSectionOffset + 64);
    expect(await readAppImageUpdateInfo(filePath)).toBe("zsync|https://example.invalid/app.zsync");
    const expectedTail = Buffer.alloc(64 - Buffer.byteLength("zsync|https://example.invalid/app.zsync"));
    expect(sectionBytes.subarray(Buffer.byteLength("zsync|https://example.invalid/app.zsync")).equals(expectedTail)).toBe(true);
  });

  it("rejects binaries missing Type 2 magic, missing .upd_info, NUL bytes, or overflowing values", async () => {
    const directory = createTempDir();

    const noMagic = join(directory, "no-magic.AppImage");
    writeFileSync(noMagic, buildSyntheticAppImage({ is64: true, includeType2Magic: false }).buffer);
    await expect(embedAppImageUpdateInfo(noMagic, "zsync|a")).rejects.toThrow("Type 2 magic");

    const noSection = join(directory, "no-section.AppImage");
    writeFileSync(noSection, buildSyntheticAppImage({ is64: true, includeUpdateSection: false }).buffer);
    await expect(embedAppImageUpdateInfo(noSection, "zsync|a")).rejects.toThrow(".upd_info");

    const tinySection = join(directory, "tiny.AppImage");
    writeFileSync(tinySection, buildSyntheticAppImage({ is64: true, updateSectionSize: 8 }).buffer);
    await expect(embedAppImageUpdateInfo(tinySection, "12345678")).rejects.toThrow("exceeds .upd_info capacity");
    await expect(embedAppImageUpdateInfo(tinySection, "a\0b")).rejects.toThrow("NUL");
  });

  it("updates event.updateInfo.sha512 after patching and invokes zsync generation on the final bytes", async () => {
    const directory = createTempDir();
    const appImagePath = join(directory, "Asterism-linux-x86_64.AppImage");
    const { buffer } = buildSyntheticAppImage({ is64: true, updateSectionSize: 256 });
    writeFileSync(appImagePath, buffer);

    const prePatchSha512 = createHash("sha512").update(buffer).digest("base64");
    const event = {
      file: appImagePath,
      updateInfo: { size: buffer.length, sha512: prePatchSha512, blockMapSize: 42 },
    };

    let observedUpdateInfoDuringZsync = "";
    const zsyncPath = await finalizeAppImageUpdateMetadata(event, { owner: "d3ara1n", name: "asterism" }, async file => {
      observedUpdateInfoDuringZsync = await readAppImageUpdateInfo(file);
      return `${file}.zsync`;
    });

    const postPatchSha512 = createHash("sha512").update(readFileSync(appImagePath)).digest("base64");
    expect(zsyncPath).toBe(`${appImagePath}.zsync`);
    expect(observedUpdateInfoDuringZsync).toBe("gh-releases-zsync|d3ara1n|asterism|latest|Asterism-linux-x86_64.AppImage.zsync");
    expect(event.updateInfo.sha512).toBe(postPatchSha512);
    expect(event.updateInfo.sha512).not.toBe(prePatchSha512);

    // Non-AppImage artifacts must be ignored without invoking zsync.
    let called = false;
    const ignored = await finalizeAppImageUpdateMetadata(
      { file: join(directory, "Asterism-mac-arm64.dmg") },
      { owner: "d3ara1n", name: "asterism" },
      async () => {
        called = true;
        return "";
      },
    );
    expect(ignored).toBeUndefined();
    expect(called).toBe(false);
  });
});
