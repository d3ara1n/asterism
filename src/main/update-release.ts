import { gt, valid } from "semver";
import { z } from "zod";

const tag = z.string().refine(value => valid(value) !== null, "Expected a semantic version tag.").nullable();
export const updateIndexSchema = z.object({ stable: tag, prerelease: tag });
export type UpdateIndex = z.infer<typeof updateIndexSchema>;

/** Opting into previews still includes stable releases, including a preview's promotion. */
export function selectUpdateRelease({ stable, prerelease }: UpdateIndex, current: string, includePrerelease: boolean) {
  if (includePrerelease && prerelease && (!stable || gt(prerelease, stable))) {
    return gt(prerelease, current) ? { tag: prerelease, prerelease: true } : null;
  }
  return stable && gt(stable, current) ? { tag: stable, prerelease: false } : null;
}
