# Accept delivery of the reviewed edition

Filed: 2026-12-21

Use [Release operations](../docs/development/releasing.md) for a separately authorized preview and stable promotion. Verify that the workflow publishes the reviewed JSON for both channels, plus the exact reviewed WebP for stable only. Check the source commit, baseline, GitHub changelog, matching package versions, installers and updater metadata. A stable edition must be editable after testing without changing the candidate source.

Local planning and asset assembly do not verify Actions, CDN availability, signing, npm distribution or installed updates. No publication is authorized by this task.
