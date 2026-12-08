import { referenceDragType } from "@asterism-app/sdk/renderer";

/** Only transfer types are available during hover. Internal reference drags belong to the editor. */
export function isFileDrag(types: readonly string[]): boolean {
  return types.includes("Files") && !types.includes(referenceDragType);
}

export interface DropTransferItemLike {
  readonly kind?: string;
  getAsFile?(): File | null;
  webkitGetAsEntry?(): { readonly isDirectory?: boolean } | null;
}

export interface DropTransferLike {
  readonly items?: ArrayLike<DropTransferItemLike>;
  readonly files?: ArrayLike<File>;
}

export interface ClassifiedFileDrop {
  readonly files: File[];
  readonly directories: File[];
  readonly all: File[];
}

/**
 * Inspect a drop payload synchronously before the browser clears the DataTransfer object.
 * Separates regular files from dropped directories while preserving the original drop order in `all`.
 */
export function classifyFileDrop(transfer: DropTransferLike): ClassifiedFileDrop {
  const files: File[] = [];
  const directories: File[] = [];
  const all: File[] = [];
  const items = transfer.items ? Array.from(transfer.items) : [];
  const fileItems = items.filter(item => item.kind === undefined || item.kind === "file");

  if (fileItems.length > 0) {
    for (const item of fileItems) {
      const file = item.getAsFile?.() ?? null;
      if (!file) continue;
      all.push(file);
      if (item.webkitGetAsEntry?.()?.isDirectory) directories.push(file);
      else files.push(file);
    }
    if (all.length > 0) return { files, directories, all };
  }

  for (const file of transfer.files ? Array.from(transfer.files) : []) {
    all.push(file);
    files.push(file);
  }
  return { files, directories, all };
}

/** Resolve a complete batch synchronously on drop. Never substitute filenames for missing paths. */
export function droppedPathText(files: readonly File[], pathForFile: (file: File) => string | null): string | null {
  const paths: string[] = [];
  for (const file of files) {
    const path = pathForFile(file);
    if (!path) return null;
    paths.push(path);
  }
  return paths.length ? paths.join("\n") : null;
}

/** Resolve dropped directories to unique local paths in drop order; returns null if any directory lacks a local path. */
export function droppedDirectoryPaths(directories: readonly File[], pathForFile: (file: File) => string | null): string[] | null {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const directory of directories) {
    const path = pathForFile(directory);
    if (!path) return null;
    if (!seen.has(path)) {
      seen.add(path);
      paths.push(path);
    }
  }
  return paths.length ? paths : null;
}
