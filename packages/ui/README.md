# Shared UI

This package contains controls and presentation helpers shared by the application and plugins.

Shared containers own common layout, focus, and appearance. Business components supply content and behavior through those facilities rather than reproducing styles.

The subpaths in `package.json` `exports` form the plugin-facing surface. At runtime, plugin bundles resolve these imports to the host's instances, so every plugin shares one copy of each control, its providers, and its styles. Files outside those exports are implementation details.

The shared Markdown control renders history, live output and share documents with Comark and Comark UI. It uses the host's typography, reference links, embedded document images and plugin-provided fenced previews. Markdown code and file views share Pierre's highlighter and palettes. The preset supplies code controls, MathML formulas, local Mermaid rendering and rich content blocks.

Application state and domain services remain outside this package.
