/** Local decoder input. Only the runtime resolves a captured file to its sealed path. */
export type RasterRequest =
  | { path: string; kind: "inspect" | "thumbnail" }
  | { path: string; kind: "page"; page: number };
export type RasterResult =
  | { kind: "image"; mediaType: string }
  | { kind: "raster"; bytes: Uint8Array<ArrayBuffer>; mediaType: "image/jpeg" | "image/png"; pages: number }
  | { kind: "error"; code: "preview_too_large" | "preview_password" | "unavailable" };
export type RasterRenderer = (request: RasterRequest, signal: AbortSignal) => Promise<RasterResult>;
