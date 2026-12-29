import { z } from "zod";

/** Registry identities are shared by installation and discovery. Only catalog listings require a scope. */
export const npmPackageName = z.string().regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u);
