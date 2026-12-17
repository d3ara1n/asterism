# Shared UI

This package contains controls and presentation helpers shared by the application and plugins.

Shared containers own common layout, focus, and appearance. Business components supply content and behavior through those facilities rather than reproducing styles.

The subpaths in `package.json` `exports` form the plugin-facing surface. At runtime, plugin bundles resolve these imports to the host's instances, so every plugin shares one copy of each control, its providers, and its styles. Files outside those exports are implementation details.

Markdown is one of these controls. It renders history and live output with the same component. Historical and remounted content uses static rendering, while live output mounts the streaming renderer and stays mounted after generation ends as animations refold back to plain text. It also covers code with copyable source, math, Mermaid diagrams themed from the host tokens with image copy and export, document-local footnotes, and skill, resource, and web links. Typography and KaTeX styles come from the host stylesheet.

Application state and domain services remain outside this package.
