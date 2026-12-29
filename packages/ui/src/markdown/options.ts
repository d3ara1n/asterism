import { createMarkdownParser, createSerializedMarkdownParser, type ComarkPlugin, type MarkdownExitPlugin } from "comark";
import attributes from "comark/plugins/attributes";
import components from "comark/plugins/components";
import linkify from "comark/plugins/linkify";
import security from "comark/plugins/security";
import taskList from "comark/plugins/task-list";
import { kebabCase, visit } from "comark/utils";
import comarkUi from "comark-ui/react";
import { codeFences } from "./fences";
import { markdownShiki } from "./highlight";

// Comark's core includes tables and strikethrough. HTML stays literal without the HTML plugin.
export const parseStandardMarkdown = createMarkdownParser({
  registerDefaultPlugins: false,
  autoClose: false,
  plugins: [linkify(), taskList(), security({ allowedProtocols: ["http", "https"] })],
});

const ui = comarkUi({
  // Asterism owns prose, navigation, document images and workbench motion.
  typeset: false, tableLayout: false, links: false, chips: false, zoom: false, motion: false,
  shiki: markdownShiki,
  github: { html: false, references: false },
  footnotes: { hr: false },
  // Keep the preset's no-file readers. No remote diagram rendering, external players or icon downloads.
  include: false, diagrams: false, embed: false, media: false, icon: { fetch: false },
});
export const blockComponents = ui.components;
const allowedTags = [...ui.tags, ...Object.keys(blockComponents).map(kebabCase), "template", "custom-fence"];

const markdownRules: MarkdownExitPlugin = md => {
  // Leave brackets to Markdown's link grammar.
  md.disable("comark_inline_span");
  md.set({ html: true });
  // Filter authored tokens before plugins generate their own elements (e.g. task checkboxes).
  // The output vocabulary includes renderer-only components that aren't valid Markdown inputs.
  md.core.ruler.after("inline", "asterism-markdown", state => {
    state.tokens = state.tokens.filter(token => token.type !== "html_block");
    for (const block of state.tokens) {
      if (block.children) block.children = block.children.filter(token => token.type !== "html_inline");
      for (const token of block.children ?? [block]) {
        if (token.attrs) token.attrs = token.attrs.filter(([name]) => name !== "as" && name !== "is");
        if (!token.type.startsWith("mdc_inline_component") && !token.type.startsWith("mdc_block")) continue;
        if (token.tag === "template" || Object.hasOwn(ui.componentInfo, token.tag)) continue;
        if (token.nesting === 0) {
          token.type = "text";
          token.content = ":" + token.tag;
        } else {
          token.tag = token.block ? "div" : "span";
        }
        token.attrs = null;
      }
    }
  });
};

// The preset transforms a whole input tree. Reused nodes already contain its output:
// processing them twice would treat rendered steps, file trees and metrics as source.
const plugins: ComarkPlugin[] = [
  linkify(), taskList(), components(), attributes(),
  {
    name: "asterism-markdown",
    markdownItPlugins: [markdownRules],
    post(state) {
      if (!state.reusableNodes?.length) return;
      state.messagePrefix = state.reusableNodes;
      state.reusableNodes = [];
      state.tree.nodes = state.tree.nodes.slice(state.messagePrefix.length);
    },
  },
  ...ui.plugins,
  {
    name: "asterism-document",
    post(state) {
      // Chart diagnostics use one-based ordinals within the batch the preset just processed.
      const issues = state.tree.meta.issues;
      if (Array.isArray(issues) && issues.length) {
        let ordinal = 0;
        visit(state.tree, node => Array.isArray(node) && node[0] === "chart", node => {
          if (!Array.isArray(node)) return;
          const key = "`::chart` " + ++ordinal;
          const detail = issues.filter(issue => typeof issue === "string" && (issue.startsWith(key + ":") || issue.startsWith(key + " ")));
          if (detail.length) node[1].diagnostic = detail.join("\n");
        });
      }
      if (!state.messagePrefix) return;
      state.reusableNodes = state.messagePrefix;
      state.tree.nodes = state.messagePrefix.concat(state.tree.nodes);
    },
  },
  security({ allowedTags }),
];

/** Each message owns its incremental parse state, not a separate copy of the preset. */
export function createMessageParser(customLanguages: readonly string[] = []) {
  const fences = codeFences(customLanguages);
  return createSerializedMarkdownParser({
    registerDefaultPlugins: false,
    plugins: [fences.plugin, ...plugins],
    autoClose: fences.autoClose,
  });
}
