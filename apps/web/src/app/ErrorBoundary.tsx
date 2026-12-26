import { Component, type ReactNode } from "react";
import { useCopy } from "../lib/ui/copy.ts";

interface Props { children: ReactNode; scope: "thread" | "app" }
interface State { error: string | null; retried: boolean }

const LINE_MAX = 160;

function firstLine(error: string): string {
  const line = error.split("\n", 1)[0] ?? "";
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line;
}

function Failure({ error, scope, retry, reload }: { error: string; scope: Props["scope"]; retry(): void; reload: boolean }) {
  const [copied, copy] = useCopy(error);
  return (
    <div className={scope === "thread" ? "tl" : "first"}>
      <div className="col">
        <p className="na render-error" role="alert">
          <span>{scope === "thread" ? "This conversation could not be shown." : "The app could not be shown."}</span>
          <button type="button" className="link" data-testid="ui.error.retry" onClick={reload ? () => window.location.reload() : retry}>{reload ? "Reload window" : "Try again"}</button>
          <button type="button" className="link" data-testid="ui.error.copy" onClick={copy}>{copied === true ? "Copied" : copied === false ? "Copy failed. Try again" : "Copy error"}</button>
          <span className="mono" style={{ flexBasis: "100%", overflowWrap: "anywhere" }}>{firstLine(error)}</span>
        </p>
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, retried: false };

  static getDerivedStateFromError(error: unknown): Pick<State, "error"> {
    return { error: error instanceof Error ? error.stack ?? error.message : String(error) };
  }

  override render() {
    if (this.state.error !== null) return <Failure error={this.state.error} scope={this.props.scope} reload={this.props.scope === "app" && this.state.retried} retry={() => this.setState({ error: null, retried: true })} />;
    return this.props.children;
  }
}
