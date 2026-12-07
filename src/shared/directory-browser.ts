import { z } from "zod";

export const directoryQuery = z.strictObject({ path: z.string().optional() });
export type DirectoryQuery = z.infer<typeof directoryQuery>;
export interface DirectoryListing {
  path: string;
  parent: string | null;
  children: { name: string; path: string }[];
}
export type DirectoryResult = { ok: true; listing: DirectoryListing }
  | { ok: false; error: { code: string; message: string } };
