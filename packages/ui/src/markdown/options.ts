import { getSharedHighlighter } from "@pierre/diffs";
import { autoCloseMarkdown, createSerializedMarkdownParser, type ComarkPlugin, type MarkdownExitPlugin } from "comark";
import attributes from "comark/plugins/attributes";
import components from "comark/plugins/components";
import linkify from "comark/plugins/linkify";
import security from "comark/plugins/security";
import taskList from "comark/plugins/task-list";
import { kebabCase } from "comark/utils";
import comarkUi from "comark-ui/react";
import { codeViewThemeOptions } from "../code-theme";
import { codeFences, deferPendingFence } from "./fences";

const ui = comarkUi({
  // Asterism owns prose, navigation, document images and workbench motion.
  typeset: false, tableLayout: false, links: false, chips: false, zoom: false, motion: false,
  shiki: {
    themes: codeViewThemeOptions.theme,
    async highlighter(language) {
      const lang = language.toLowerCase();
      const { theme: themes, preferredHighlighter } = codeViewThemeOptions;
      const shared = await getSharedHighlighter({ themes: Object.values(themes), langs: [lang], preferredHighlighter })
        .catch(() => undefined); // Unknown fence languages remain readable as plain code.
      // The workbench and the share sheet can use different schemes in the same window.
      return shared && { codeToTokens: code => shared.codeToTokens(code, {
        lang, themes, defaultColor: false, cssVariablePrefix: "--token-",
      }) };
    },
  },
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
      if (!state.messagePrefix) return;
      state.reusableNodes = state.messagePrefix;
      state.tree.nodes = state.messagePrefix.concat(state.tree.nodes);
    },
  },
  security({ allowedTags }),
];

/** Each message owns its incremental parse state, not a separate copy of the preset. */
export function createMessageParser(customLanguages: readonly string[] = []) {
  return createSerializedMarkdownParser({
    registerDefaultPlugins: false,
    plugins: [codeFences(customLanguages), ...plugins],
    // Only heal live prefixes. Final output and history parse the original source.
    autoClose: (source, streaming) => streaming ? autoCloseMarkdown(deferPendingFence(source), {
      htmlTags: false, math: true, bracketMath: true,
    }) : source,
  });
}
