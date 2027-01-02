# Use plugins and skills

Consider what you want to change about a code review:

- **Agent role:** If you want the Agent to lead every review with the most serious finding, make that a standing instruction.
- **Skill:** If database changes need a particular review procedure, capture the checks for migrations, data loss, and rollback in a skill. Different roles can use it when the task calls for it.
- **Plugin:** If the review needs a new integration with a code hosting service, a plugin can supply it. First check whether an existing resource already offers the operation and just needs to be linked.

## Choose capabilities deliberately

A plugin can introduce resources, operations, and views, or a different Agent experience. Installing a plugin is a trust decision: its code runs locally, and resource links are not an operating-system sandbox. Choose packages whose behavior and access to your environment you accept.

The bundled builtin plugin supplies the official conversational Agent experience. It is still a plugin, not the definition of every possible Asterism session. Another plugin can organize work differently while using the same resource-centered workbench.

Add capabilities for a concrete need. A new division of responsibilities between existing Agents does not necessarily need a new plugin. Conversely, instructions alone cannot create an integration or enforce execution dependencies that the available capabilities do not implement.

Removing a plugin is not the same as undoing its work. Historical records and external effects can outlive the implementation that created them. Before relying on plugin removal as cleanup, distinguish saved material from active services and from changes made outside Asterism.

## Find and manage plugins

Open **Plugins** below **Usage** in the sidebar. **Marketplace** searches the catalog by name, author, description and keywords across languages, filters by **Official** or popular keywords, and sorts by popularity, stars, recent updates, listing date, or name. The **Official** badge identifies the npm scope `@asterism-plugins`, not a publisher-supplied keyword. A listing is not a security review. **Recently listed** refers to the date a plugin joined the catalog, while **Recently updated** uses the release date for the running channel. Packages without a known release date appear last, in name order.

Open a listing to inspect its README, metrics, repository links, declared peer requirements, and recent npm versions. Cards use cached metrics but may load remote icons. Download counts are public npm counts, not Asterism install counts. The catalog and previously opened package details are cached locally for offline browsing. Refresh the catalog for a new snapshot or refresh an individual package for its public npm details. Neither operation installs an update.

**Install**, **Update** and **Reinstall…** resolve the current release when you request it. Enter only a package name for a direct npm installation. A running stable build uses the publisher's `latest` tag. A running preview build uses `next` whenever present, even if its version number is lower, and `latest` otherwise. Changing which application updates you receive does not change the running build. Version history and peer ranges are informational, not a compatibility filter or version picker.

Review the actual package and exact version before confirming. If the version is already installed, the action is **Reinstall**, not an update. Close the review to discard it. After confirmation, closing the installer leaves the installation running. Reopen it from the Plugins page to approve builds or cancel the installation. Your configured registry can differ from public npm. If you already have a local copy, including a directory with the same plugin ID, open **Manage** to configure that copy instead.

**Local** works without the catalog and reuses cached version data to highlight available npm updates. Add a built directory or enter an npm package directly, manage enabled plugins, or inspect loading errors. Configuration pages supplied by plugins remain in **Settings**.

Opening an npm package's details can send its name to the public npm registry and download statistics service, even for an unlisted package installed from a private registry. Opening a local directory plugin whose ID matches a Marketplace listing also looks up that listing’s npm package. Its public documentation does not change how you manage the directory.

The README, version history, statistics and update hints describe the public package. For installation, the bundled pnpm queries your configured registry. If the two registries differ, review the version shown at confirmation.

## Separate selection from activation

Before upgrading Asterism, check that the plugins you rely on support the target release, especially those with custom cards, Dynamic Island views or terminal screens. A plugin can load successfully but fail when you open a view or start a terminal. If a required plugin has no compatible release yet, stay on your current version of Asterism.

Asterism loads completed plugin artifacts, not source projects. Adding or changing a selected package takes effect after restart. Until then, plugin management shows both what is running now and what the next startup will load: a removed plugin stays listed while it still runs, and undoing the removal before restarting restores its previous position and enablement. A successful download, build, or metadata inspection does not establish that the plugin's storage and contributions will initialize successfully.

For a local directory, choose the package root with its completed build. You own that directory, its dependencies, and any Git workflow. Build changes explicitly before restarting; source edits alone do not update the running plugin. Removing the registration does not delete your directory. Rebuilding replaces the plugin's output; a running application can then fail to load parts it had not loaded yet, until you restart it.

Bundled packages arrive with the application. Removing one from the selection does not remove the distribution's copy; adding it back still uses the restart boundary. The difference is source ownership, not execution format or lifecycle.

For npm-managed packages, the application owns the downloaded installation and records an exact version. Updating prepares another installation for the next restart; the running plugin keeps its current files. An installation failure leaves the previous selection intact, while an initialization failure after restart is reported rather than silently downgrading code or data. Restarting does not follow a registry tag or fetch missing packages.

Prebuilt JavaScript can still depend on native packages with installation scripts. Unreviewed dependency builds pause installation for an explicit decision. Those scripts run with the current user's permissions, not inside a plugin sandbox. Approval does not establish that a package supports the application's Electron runtime or the current operating system; missing tools and incompatible native binaries remain visible failures.

A data recovery point retains managed package selections and dependency lockfiles, not every downloaded package. For a missing or broken installation, open the local plugin details. Use **Update** if offered, or **Reinstall…** beside a loading issue or under **Details & versions**. Expand **Technical details** to read and copy the original diagnostics. This installs the current channel release, not a historical version. If the same version is still current, the installer can reuse its saved dependency choices and approvals. If a required API is missing, check for updates to the application and the relevant plugins. Uninstalling managed code retains plugin data, credentials, session objects, and history.

A plugin can depend on a public capability supplied by another enabled plugin. Installing an authoring API package or an ordinary npm dependency does not activate that provider. An unavailable provider can therefore make a consumer unavailable even when all its package files are present. This preserves shared contract identity instead of silently substituting a private copy.

## Use skills for selected methods

A skill is useful when you want to reuse a procedure, evaluation standard, or handoff convention. It can carry supporting material so the Agent can consult a method when relevant instead of burdening every task with its full instructions.

Choose methods that fit the task. You can ask for a particular skill explicitly, or let the Agent identify a relevant one from the available descriptions. Installing a skill makes a method available; it does not mean that every task should follow it.

Skills can come from your personal `~/.agents/skills` directory, enabled plugins, or linked resources—such as `.agents/skills` inside a linked Directory. For example, the bundled `builtin` plugin ships [workflow skills](workflows.md#built-in-workflow-skills) out of the box, and any personal or linked-Directory skill with the same name overrides the plugin-supplied version. Personal and plugin-supplied skills can be enabled or disabled individually in **Settings → Skills** without deleting files; a disabled copy stays readable in Settings for preview but is excluded when it wins override resolution, while a higher-priority enabled copy (such as one from a linked Directory) still replaces it as a whole. Linked resource skills apply only while that resource is linked to the Agent and take precedence over user and plugin skills with the same name. A skill package's `SKILL.md` frontmatter can declare standard metadata (`license`, `compatibility`, `metadata`, `allowed-tools`) as well as `disable-model-invocation: true`, which hides an enabled skill from automatic model suggestions while keeping it readable when you request it explicitly.

A skill supplies neither missing resources nor executable capabilities. It also does not grant approval for actions you have reserved. If a method calls for publication or an external change, the working agreement and available resources still matter.

## Make reusable instructions worth reusing

Keep the current project's scope and acceptance criteria in its task or shared material so the same role and skill remain useful on other projects.

When adapting a skill, preserve the purpose behind its steps rather than accumulating exceptions for unrelated tasks. A useful method explains the judgment it supports, what evidence matters, and when to stop or ask for a decision. Exact operation syntax belongs to the capability that implements the operation, not to a second catalog inside the skill.

For example, a review skill might ask the Agent to distinguish observations from assumptions and report unresolved decisions. It need not duplicate the file-reading operations available in the current workbench.
