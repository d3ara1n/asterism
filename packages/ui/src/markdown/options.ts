import type { StreamdownProps } from "@lobehub/streamdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { remarkCodeFences } from "./fences";

/** Historical and live content share the same Markdown grammar. */
export const markdownOptions = {
  skipHtml: true,
  // Single dollars are literal text (currency and shell variables); formulas use $$ delimiters.
  remarkPlugins: [remarkGfm, [remarkMath, { singleDollarTextMath: false }], remarkCodeFences],
  rehypePlugins: [[rehypeKatex, { trust: false }]],
  // Destinations pass through unchanged; the `a` and `img` components decide what each one becomes.
  urlTransform: (url: string) => url,
} satisfies Omit<StreamdownProps, "content">;
