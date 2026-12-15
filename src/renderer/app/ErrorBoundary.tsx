import { commonMessages } from "@asterism-app/ui/messages/common";
import { useI18n } from "../shared/i18n";
import { describeRendererFailure, formatRendererFailure } from "@asterism-app/runtime/shared/renderer-failure-details";
import { FailureScreen } from "./FailureScreen";
import { reportRendererFailure } from "../shared/failure";

import { Component, type ReactNode } from "react";

/** Rendering error fallback: displays copyable errors and component stacks; reloading returns home, and saved work is read from persistence. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; stack: string | null }> {
  state = { error: null as Error | null, stack: null as string | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error("Renderer failed to display the workspace.", error);
    reportRendererFailure("render", error, info.componentStack);
    this.setState({ stack: info.componentStack ?? null });
  }
  render() {
    const { error, stack } = this.state;
    if (!error) return this.props.children;
    const details = formatRendererFailure(describeRendererFailure("render", error, stack));
    return <RenderFailure details={details} />;
  }
}

function RenderFailure({ details }: { details: string }) {
  const i18n = useI18n();
  return <FailureScreen title={i18n.text(commonMessages.renderFailedTitle)} body={i18n.text(commonMessages.renderFailedBody)}
    details={details} actions={[{ label: i18n.text(commonMessages.reload), run: () => window.location.reload() }]} />;
}
