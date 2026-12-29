import { expect, it } from "vitest";
import { parseCommit, type ReleaseInput } from "./release-commits.ts";
import { assembleWhatsNew, editorialRange } from "./release-materials.ts";

const preview: ReleaseInput = {
  mode: "prerelease", sourceSha: "head", sourceTag: null, repository: "example/app",
  tags: ["v1.0.0-prerelease.2", "v1.0.0"],
  commits: [parseCommit("head", "feat(app): add search"), parseCommit("base", "fix(app): restore tabs")],
  releases: [
    { tag: "v1.0.0-prerelease.2", prerelease: true, sha: "base", publishedAt: "2026-01-01" },
    { tag: "v1.0.0", prerelease: false, sha: "base", publishedAt: "2026-01-02" },
  ],
};

it("keeps the preview baseline when its commit was subsequently promoted", () => {
  expect(editorialRange(preview).previousTag).toBe("v1.0.0-prerelease.2");
});

it("compares a promotion to stable even when the candidate and a newer preview are published", () => {
  const candidate = { tag: "v1.1.0-prerelease.1", prerelease: true, sha: "head", publishedAt: "2026-01-03" };
  const release: ReleaseInput = { ...preview, mode: "release", sourceTag: candidate.tag,
    releases: [...preview.releases, candidate, { ...candidate, sha: "later", tag: "v2.0.0-prerelease.1" }] };
  expect(editorialRange(release).previousTag).toBe("v1.0.0");
});

it("rejects approved text for a different source even when the proposed version is unchanged", () => {
  const draft = { sourceSha: "other", previousTag: "v1.0.0-prerelease.2", previousSha: "base",
    content: { channel: "prerelease", sections: [{ kind: "features",
      items: [{ description: { en: "Search saved sessions.", "zh-Hans": "搜索已保存的会话。" }, highlight: true }] }] } };
  expect(() => assembleWhatsNew(preview, "1.1.0-prerelease.1", draft)).toThrow("range");
});
