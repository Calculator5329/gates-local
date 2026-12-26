import { recheckRuntime } from "../lib/session/index.ts";
import { type State, useStore } from "../lib/store/store.ts";
import { INSTALL_TITLE, PORT_TAKEN, failWords, rtOf, searching, usableOf } from "../runtime/words.tsx";

type Listless = Pick<State, "conn" | "runtime" | "modelsFailed">;
type Why = { readonly text: string; readonly retry: boolean };

const wait = (text: string): Why => ({ text: `${text}…`, retry: false });
const over = (text: string): Why => ({ text: `${text}.`, retry: true });

function whyUnlisted(s: Listless): Why {
  const reading = wait("Checking which models are installed");
  if (usableOf(s)) return s.modelsFailed ? over("Couldn't read installed models") : reading;
  switch (rtOf(s)) {
    case "offline":
      return s.conn.kind === "down" ? wait("Reconnecting to Gates Local") : reading;
    case "starting":
      return s.runtime === undefined ? reading : wait(searching(s) ? "Looking for Ollama" : "Starting Ollama");
    case "installing":
      return wait(INSTALL_TITLE);
    case "missing":
      return over("Ollama isn't installed");
    case "stopped":
      return over("Ollama isn't running");
    case "wrong":
      return over(PORT_TAKEN);
    case "error":
      return over(failWords(s.runtime?.failure).title);
    case "ready":
      return reading;
  }
}

const Retry = ({ testId }: { testId: string }) => (
  <button type="button" className="co-act" data-testid={testId} onClick={() => void recheckRuntime()}>Retry</button>
);

export function Unlisted({ testId }: { testId: string }) {
  const text = useStore((s) => whyUnlisted(s).text);
  const retry = useStore((s) => whyUnlisted(s).retry);
  return retry ? <>{text} <Retry testId={testId} /></> : text;
}

export const StaleList = ({ testId }: { testId: string }) => <>This list may be out of date. <Retry testId={testId} /></>;
