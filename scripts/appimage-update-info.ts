import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { basename } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const elfMagic = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
const appImageType2Magic = Buffer.from([0x41, 0x49, 0x02]);
const updateInfoSectionName = ".upd_info";

export interface GitHubRepositoryRef {
  readonly owner: string;
  readonly name: string;
}

export interface ElfSectionLocation {
  readonly offset: number;
  readonly size: number;
}

export interface AppImageArtifactEvent {
  readonly file: string;
  updateInfo?: Record<string, unknown>;
}

/** Build the AppImage Update Specification string for a GitHub Releases zsync asset. */
export function githubAppImageUpdateInfo(
  repository: GitHubRepositoryRef,
  artifactFileName: string,
  release = "latest",
): string {
  return `gh-releases-zsync|${repository.owner}|${repository.name}|${release}|${artifactFileName}.zsync`;
}

async function readExact(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await handle.read(buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) throw new Error(`Unexpected end of file while reading AppImage ELF metadata at offset ${position + filled}.`);
    filled += bytesRead;
  }
  return buffer;
}

function safeInt(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`AppImage ELF field ${label} exceeds safe integer range.`);
  return Number(value);
}

/** Locate an ELF section inside a Type 2 AppImage without loading the SquashFS payload into memory. */
export async function locateAppImageElfSection(handle: FileHandle, sectionName: string): Promise<ElfSectionLocation> {
  const { size: fileSize } = await handle.stat();
  if (fileSize < 64) throw new Error("AppImage is too small to contain an ELF header.");
  const header = await readExact(handle, 64, 0);
  if (!header.subarray(0, 4).equals(elfMagic)) throw new Error("AppImage does not start with an ELF header.");
  if (!header.subarray(8, 11).equals(appImageType2Magic)) throw new Error("AppImage is missing the Type 2 magic signature.");

  const elfClass = header[4];
  const elfData = header[5];
  if (elfClass !== 1 && elfClass !== 2) throw new Error(`Unsupported ELF class: ${elfClass}.`);
  if (elfData !== 1 && elfData !== 2) throw new Error(`Unsupported ELF endianness: ${elfData}.`);

  const is64 = elfClass === 2;
  const littleEndian = elfData === 1;
  const readU16 = (buffer: Buffer, offset: number) => littleEndian ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset);
  const readU32 = (buffer: Buffer, offset: number) => littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
  const readU64 = (buffer: Buffer, offset: number) =>
    safeInt(littleEndian ? buffer.readBigUInt64LE(offset) : buffer.readBigUInt64BE(offset), "uint64");

  const shoff = is64 ? readU64(header, 40) : readU32(header, 32);
  const shentsize = is64 ? readU16(header, 58) : readU16(header, 46);
  const shnum = is64 ? readU16(header, 60) : readU16(header, 48);
  const shstrndx = is64 ? readU16(header, 62) : readU16(header, 50);

  const minEntrySize = is64 ? 64 : 40;
  if (shoff === 0 || shnum === 0 || shentsize < minEntrySize || shstrndx >= shnum) {
    throw new Error("AppImage ELF section header table is missing or malformed.");
  }

  const tableSize = shnum * shentsize;
  if (shoff + tableSize > fileSize) throw new Error("AppImage ELF section header table extends past end of file.");
  const table = await readExact(handle, tableSize, shoff);

  const sectionBounds = (index: number): ElfSectionLocation => {
    const entryOffset = index * shentsize;
    const offset = is64 ? readU64(table, entryOffset + 24) : readU32(table, entryOffset + 16);
    const size = is64 ? readU64(table, entryOffset + 32) : readU32(table, entryOffset + 20);
    if (offset + size > fileSize) throw new Error(`AppImage ELF section #${index} extends past end of file.`);
    return { offset, size };
  };

  const strtabBounds = sectionBounds(shstrndx);
  const strtab = await readExact(handle, strtabBounds.size, strtabBounds.offset);

  for (let index = 0; index < shnum; index++) {
    const nameOffset = readU32(table, index * shentsize);
    if (nameOffset >= strtab.length) continue;
    const end = strtab.indexOf(0, nameOffset);
    const name = strtab.subarray(nameOffset, end === -1 ? strtab.length : end).toString("utf8");
    if (name === sectionName) return sectionBounds(index);
  }
  throw new Error(`AppImage ELF section ${sectionName} was not found.`);
}

/** Write the update information string into the AppImage `.upd_info` ELF section in place. */
export async function embedAppImageUpdateInfo(filePath: string, updateInformation: string): Promise<void> {
  if (updateInformation.length === 0) throw new Error("AppImage update information must not be empty.");
  if (updateInformation.includes("\0")) throw new Error("AppImage update information must not contain NUL bytes.");

  const encoded = Buffer.from(updateInformation, "utf8");
  const handle = await open(filePath, "r+");
  try {
    const section = await locateAppImageElfSection(handle, updateInfoSectionName);
    if (encoded.length >= section.size) {
      throw new Error(`AppImage update information (${encoded.length} bytes) exceeds ${updateInfoSectionName} capacity (${section.size - 1} bytes).`);
    }
    const payload = Buffer.alloc(section.size);
    encoded.copy(payload);
    let written = 0;
    while (written < payload.length) {
      const { bytesWritten } = await handle.write(payload, written, payload.length - written, section.offset + written);
      if (bytesWritten === 0) throw new Error(`Failed to write AppImage ${updateInfoSectionName} section.`);
      written += bytesWritten;
    }
  } finally {
    await handle.close();
  }
}

/** Read the NUL-terminated update information string stored in the `.upd_info` ELF section. */
export async function readAppImageUpdateInfo(filePath: string): Promise<string> {
  const handle = await open(filePath, "r");
  try {
    const section = await locateAppImageElfSection(handle, updateInfoSectionName);
    const buffer = await readExact(handle, section.size, section.offset);
    const end = buffer.indexOf(0);
    return buffer.subarray(0, end === -1 ? buffer.length : end).toString("utf8");
  } finally {
    await handle.close();
  }
}

/** Stream a file and return its base64-encoded SHA-512 digest matching electron-updater manifests. */
export async function hashFileSha512(filePath: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    const stream = createReadStream(filePath);
    stream.on("data", chunk => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("base64")));
  });
}

/** Generate a sidecar `.zsync` file pointing at the relative AppImage filename in the same release. */
export async function writeZsyncFile(filePath: string): Promise<string> {
  const zsyncPath = `${filePath}.zsync`;
  try {
    await execFileAsync("zsyncmake", ["-u", basename(filePath), "-o", zsyncPath, filePath]);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error(`zsyncmake is required to generate ${basename(zsyncPath)}. Install the zsync package.`);
    }
    throw error;
  }
  return zsyncPath;
}

/**
 * Embed AppImage update metadata before electron-builder emits `latest-linux.yml`, keeping both
 * AppImageUpdate (`.upd_info` + `.zsync`) and electron-updater (`latest-linux.yml` sha512) consistent.
 */
export async function finalizeAppImageUpdateMetadata(
  event: AppImageArtifactEvent,
  repository: GitHubRepositoryRef,
  generateZsync: (filePath: string) => Promise<string> = writeZsyncFile,
): Promise<string | undefined> {
  if (!event.file.endsWith(".AppImage")) return undefined;

  const updateInformation = githubAppImageUpdateInfo(repository, basename(event.file));
  await embedAppImageUpdateInfo(event.file, updateInformation);
  if (event.updateInfo && typeof event.updateInfo === "object") {
    event.updateInfo.sha512 = await hashFileSha512(event.file);
  }
  return await generateZsync(event.file);
}
