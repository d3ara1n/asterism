# Deliver a plugin artifact

The application loads completed plugin artifacts; it does not compile plugin source on startup. Treat authoring, building, and loading as distinct checks. Consult the target builder's source and command help for configuration and invocation.

## Preserve runtime identity

Compile plugin-owned implementation and public declarations together within their realm. Keep backend and browser dependencies on their respective sides. Dependencies supplied by the application or another enabled plugin stay external; bundling a private copy would split shared identity even when its types agree. Keep private dependencies with the plugin and validate that their installed files are sufficient outside the development workspace.

## Declare application-supplied modules as peers

The table lists the modules the application supplies as public plugin interfaces. When your plugin source imports one, declare its package in `peerDependencies` (for example, `motion` for `motion/react`). The builder rejects a direct import without that peer declaration.

| Realm | Modules |
| --- | --- |
| Backend | `zod`, `@asterism-app/sdk/contracts`, `@asterism-app/sdk/runtime` |
| Renderer | `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `react-intl`, `zod`, `@asterism-app/sdk/contracts`, `@asterism-app/sdk/renderer`, `@asterism-app/sdk/ui`, `motion/react`, `sonner`, `radix-ui` |

Use the exact specifier listed for the realm; other subpaths of these packages are not supplied. The application's major version of each package is part of its plugin interface; declare a compatible peer range. A shared module that a newer application adds is available only to plugins loaded by that application, and an artifact that imports it fails to load in an older one. Artifacts built earlier keep their private copies and still load.

Style plugin-owned layout and custom surfaces with CSS Modules (`*.module.css`) consuming the host's CSS custom properties and semantic layer/type classes, and import shared workbench controls from `@asterism-app/sdk/ui`. The builder scopes every CSS Module class name with the plugin ID and stylesheet path so plugin stylesheets never collide with the host or with each other in the shared document.

If a component library imports `radix-ui`, declare `radix-ui` as a peer of your plugin even if your own code never imports it. The builder then leaves the library's `radix-ui` import external, so its popovers use the application's layer stack and its tooltips use the application's tooltip provider. Without that peer, the builder can bundle a private Radix instance instead. The peer only matches `radix-ui`: it does not redirect imports from `@radix-ui/react-*` or replace Radix code already bundled into a library.

## Private dependencies

Use `devDependencies` for private libraries bundled into the browser output. Backend imports normally stay external: put packages that Node must resolve at runtime in `dependencies`. This preserves native binaries, package-relative files and conditional exports.

For self-contained JavaScript helpers, list their package names in `asterism.build.bundleRuntime` and declare them in `devDependencies`. The list applies to all backend entries, including storage and public modules. It is explicit, not recursive: imports of unlisted packages remain external and require a runtime or peer declaration.

Bundled CommonJS helpers can `require` Node built-ins and shared peers. Node resolves external requests from the emitted backend chunk, not the helper's original package directory. Keep shared peers, public packages, native modules, dynamic file lookups and code relying on package-local resolution out of the bundle list. Verify the packed output without the authoring workspace.

## Deliver and verify the same package

Build from a clean checkout and inspect what is actually packed. Ship the completed artifact and any metadata and resources that it references; users should not need the authoring toolchain. Check styles, lazy code, workers, and assets when the plugin depends on them, not just the entry that loads first.

Test the artifact in the intended application and with the intended providers. A failed build is not a new artifact, and rebuilding while the host is running does not update its captured graph. Restart before evaluating the new build. A typecheck cannot establish that delivered files load or that the plugin works after installation.
