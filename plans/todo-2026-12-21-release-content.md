# Verify stable edition delivery

Filed: 2026-12-21

The [Preview 4 workflow](https://github.com/d3ara1n/asterism/actions/runs/51589452626) published the [approved edition](../releases/3.0.0-prerelease.4/whats-new.json) without artwork. The released JSON matched the reviewed content and Preview 3 baseline. The tag pointed to the application source, not the materials commit. The GitHub changelog, package versions, installers and updater metadata were present.

At the next separately authorized [stable promotion](../docs/development/releasing.md#promote-a-candidate), verify that the stable tag points to the tested candidate even though the materials were prepared later. Compare the published JSON and WebP with the approved stable edition, including the previous stable baseline. Check the changelog, matching package versions, installers and updater metadata. Local assembly alone does not verify delivery. This task does not authorize publication.
