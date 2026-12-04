import type { ReactNode } from "react";
import type { ToolRenderProps } from "@asterism-app/sdk/renderer";

/** Function component form: the same component can serve argument, execution, and result states. */
type View = (props: ToolRenderProps) => ReactNode;

/** All three states share the same header; the body appears only in the final result. */
export function settledBodyViews(headerRenderer: View, bodyRenderer: View) {
  return { input: { headerRenderer }, execution: { headerRenderer, bodyRenderer: null }, result: { headerRenderer, bodyRenderer } };
}
