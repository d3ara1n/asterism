# Deliver a plugin artifact

The application loads completed plugin artifacts; it does not compile plugin source on startup. Treat authoring, building, and loading as distinct checks. Consult the target builder's source and command help for configuration and invocation.

## Preserve runtime identity

Compile plugin-owned implementation and public declarations together within their realm. Keep backend and browser dependencies on their respective sides. Dependencies supplied by the application or another enabled plugin stay external; bundling a private copy would split shared identity even when its types agree. Keep private dependencies with the plugin and validate that their installed files are sufficient outside the development workspace.

## Declare application-supplied modules as peers

The application supplies one instance of these modules to every plugin in a realm. Declare each package in `peerDependencies`; the builder keeps the import external and rejects a private copy, including one declared as an ordinary dependency.

| Realm | Modules |
| --- | --- |
| Backend | `zod`, `@asterism-app/sdk/contracts`, `@asterism-app/sdk/runtime` |
| Renderer | `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `react-intl`, `zod`, `@asterism-app/sdk/contracts`, `@asterism-app/sdk/renderer`, `motion/react`, `sonner`, `radix-ui` |

Only these specifiers are shared. Other subpaths of the same packages are not supplied. The application's major version of each package is part of its plugin interface; declare a compatible peer range. A shared module that a newer application adds is available only to plugins loaded by that application, and an artifact that imports it fails to load in an older one. Artifacts built earlier keep their private copies and still load.

Shared modules keep application-wide state single. Radix primitives from `radix-ui` share the application's layer stack, so a plugin's popover, menu, or dialog cooperates with the application's dialogs for outside clicks, Escape, and focus, and plugin tooltips follow the application's tooltip provider. Import Radix through `radix-ui` rather than its separate `@radix-ui/react-*` packages; those, including copies inside other libraries, stay private to the plugin and keep a separate layer stack.

## Deliver and verify the same package

Build from a clean checkout and inspect what is actually packed. Ship the completed artifact and any metadata and resources that it references; users should not need the authoring toolchain. Check styles, lazy code, workers, and assets when the plugin depends on them, not just the entry that loads first.

Test the artifact in the intended application and with the intended providers. A failed build is not a new artifact, and rebuilding while the host is running does not update its captured graph. Restart before evaluating the new build. A typecheck cannot establish that delivered files load or that the plugin works after installation.
