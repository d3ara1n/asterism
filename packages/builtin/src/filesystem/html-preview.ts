const htmlFileExtension = /\.(?:html|htm)$/iu;

/** Match disk HTML documents eligible for interactive preview in DirectoryFile. */
export function isHtmlFilePath(path: string): boolean {
  return htmlFileExtension.test(path.trim());
}
