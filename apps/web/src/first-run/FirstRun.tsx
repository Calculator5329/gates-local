import { type ReactNode, useState } from "react";
import type { CatalogEntry } from "@gates-local/contracts";
import { downloadFirst } from "../runtime/first-download.ts";
import { recommendedEntry, runsAt } from "../runtime/first-offer.ts";
import { CONNECTING, INSTALL_TITLE, Looked, OWN_STOPPED, OWN_STOPPED_BODY, PORT_TAKEN, PORT_TAKEN_BODY, SLOW_MS, STALLED, STILL_CONNECTING, booting, canUseOwn, failWhy, failWords, installStep, installWords, ownCopyNote, portOf, reloadWindow, rtOf, underTitle, unread, useInstallStall, useStillConnecting, usableOf } from "../runtime/words.tsx";
import { DlButton, canCancelPull } from "../models/ModelDownloads.tsx";
import { type Verdict, aGpu, ctxFor, describeModel, etaText, gb, k, needHow, noGpu, verdictOf } from "../lib/words/format.ts";
import { Icon } from "../lib/ui/icons.tsx";
import { checkMemoryAgain } from "../fit/check-again.ts";
import { type RowPhase, phaseOf, rowOf, unreadDetail, unreadWords } from "../fit/fit-table.ts";
import { finishFirstRun, firstPull, openSettings, cancelPull, recheckRuntime } from "../lib/session/index.ts";
import { NA, type State, useStore } from "../lib/store/store.ts";
import { canChat, chatBlockedReason, chatModels, pickedModel } from "../models/pick.ts";
import { focusComposer } from "../composer/focus.ts";
import { VLabel } from "../lib/ui/ui.tsx";
import { FirstRunLoading, Shell } from "./FirstRunShell.tsx";
import { useAfter } from "../lib/ui/kit/flash.ts";

function Cta({ label, onGo, link, onLink }: { label: string; onGo: () => void; link?: string; onLink?: () => void }) {
  return (
    <div className="fr-cta">
      <button type="button" className="btn primary lg" data-testid="first-run.cta.go" onClick={onGo}>
        {label}
        <Icon id="arrow" cls="s14" />
      </button>
      {link ? (
        <button type="button" className="link" data-testid="first-run.cta.link" onClick={onLink}>
          {link}
        </button>
      ) : null}
    </div>
  );
}

function startChat(): void {
  finishFirstRun("chat");
  focusComposer();
}

// why: the first message queues while the model downloads, and the model button shows its progress
function downloadAndChat(name: string): void {
  downloadFirst(name);
  startChat();
}

const pendingWord = (phase: RowPhase): string => (phase === "checking" ? "Checking…" : "Couldn't check");

function RecCard({ tag, have, entry, size, children }: { tag: string; have: boolean; entry?: CatalogEntry | undefined; size?: number | undefined; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const catalog = useStore((s) => (s.catalog === NA ? undefined : s.catalog));
  const info = useStore((s) => s.models?.find((m) => m.name === tag));
  const cpu = useStore((s) => noGpu(s.gpu));
  const ctx = useStore((s) => ctxFor(size ?? s.numCtx, s.models, tag));
  const fit = useStore((s) => rowOf(s, tag, size));
  const phase = useStore((s) => phaseOf(s.fitTable, rowOf(s, tag, size)));
  const v = fit ? verdictOf(fit) : undefined;
  const d = describeModel(tag, catalog);
  return (
    <div className="fr-card">
      <div className="fr-m">
        <span className="nm">{d.name}</span>
        <span className="rec">
          <span className="sep">· </span>
          Recommended
        </span>
        <span className="v" data-wait="" data-watch="fit">
          {v ? <VLabel v={v} /> : pendingWord(phase)}
        </span>
      </div>
      {!have && entry ? <div className="fr-sub">{gb(entry.downloadBytes)} download</div> : null}
      <button type="button" className="think" data-testid="first-run.model.details" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>Details</span>
        <span className="th-x">
          <Icon id="down" />
        </span>
      </button>
      <div className="think-body">
        <table className="kv">
          <tbody>
            <tr>
              <td>Model</td>
              <td>
                <span className="mono">{tag}</span>
                {info?.parameterSize ? ` · ${info.parameterSize} parameters` : ""}
                {info?.quantization ? ` · ${info.quantization}` : ""}
              </td>
            </tr>
            {have && info ? (
              <tr>
                <td>On disk</td>
                <td>{gb(info.sizeBytes)}</td>
              </tr>
            ) : null}
            <tr>
              <td>Context</td>
              <td>{k(ctx)}</td>
            </tr>
            {fit ? (
              <tr>
                <td>{cpu ? "Memory" : "GPU memory"}</td>
                <td>{`${needHow(fit.source === "measured")} ${gb(fit.needVramBytes)}${cpu ? ", all in system memory (no supported GPU)" : ` of ${aGpu(fit.freeVramBytes)}`}`}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {children}
    </div>
  );
}

const rtOfState = (s: State) => rtOf(s);

function NoModels() {
  const [cancelled, setCancelled] = useState(false);
  const offered = useStore(recommendedEntry);
  const [kept, keep] = useState<string>();
  const drawn = useStore((s) => (s.catalog === NA ? undefined : s.catalog?.find((c) => c.name === kept)));
  // why: a memory check that lands late changes the verdict, never the model under the pointer
  const entry = drawn ?? offered;
  if (entry !== undefined && entry.name !== kept) keep(entry.name);
  const checked = useStore((s) => s.catalog !== NA && s.catalog?.some((c) => c.fit !== undefined) === true);
  const catalogNA = useStore((s) => s.catalog === NA);
  const pullNA = useStore((s) => s.unavailable["models.pull"] === true);
  const canCancel = useStore(canCancelPull);
  const active = useStore(firstPull);
  const p = useStore((s) => (active === undefined ? undefined : s.pulls[active]));
  const cpu = useStore((s) => noGpu(s.gpu));
  const size = useStore((s) => (entry === undefined ? undefined : runsAt(s, entry.name)));
  const fresh = useStore(s => entry === undefined ? undefined : rowOf(s, entry.name, size));
  const unreadable = useStore((s) => unreadDetail(s.fitTable));
  const st = "\u00A0";
  const tooOld = useStore((s) => chatBlockedReason(s.models, undefined));
  const sub = tooOld ?? (fresh !== undefined ? foundWords(verdictOf(fresh), cpu).sub : unreadable === undefined ? undefined : unreadWords(unreadable));
  if (active !== undefined && p !== undefined) {
    return (
      <Shell st={st} title="Downloading your first model" sub={sub}>
        <RecCard tag={active} have={false} entry={entry?.name === active ? entry : undefined}>
          <div className="fr-dl">
            <span className="fr-dl-l">{etaText(p, { speed: false })}</span>
            <DlButton
              size={p.totalBytes === undefined ? undefined : gb(p.totalBytes)}
              label={describeModel(active, undefined).name}
              p={p}
              onCancel={canCancel ? () => {
                setCancelled(true);
                void cancelPull(active);
              } : undefined}
            />
          </div>
        </RecCard>
        <Cta label="Start chatting" onGo={startChat} />
        <p className="fr-note">You can type now; replies start when the download finishes.</p>
      </Shell>
    );
  }
  if (tooOld !== undefined) {
    return (
      <Shell st={st} title="Update Ollama to chat" sub={tooOld}>
        <Cta label="Retry" onGo={() => void recheckRuntime()} />
      </Shell>
    );
  }
  if (pullNA || catalogNA) {
    return (
      <Shell st={st} title="No model installed yet">
        <p className="fr-note na">Gates Local can't download models from here. On the computer, download one in Gates Local, then press Retry.</p>
        <Cta label="Retry" onGo={() => void recheckRuntime()} />
      </Shell>
    );
  }
  if (entry === undefined) {
    return (
      <Shell st={st} title="Download your first model" sub={checked ? "This computer has too little memory for the suggested models. A smaller one may run." : undefined}>
        <Cta label="Choose a model" onGo={() => openSettings("models", true)} link="Retry" onLink={() => void recheckRuntime()} />
      </Shell>
    );
  }
  return (
    <Shell st={st} title="Download your first model" sub={sub} why={unreadable}>
      <RecCard tag={entry.name} have={false} entry={entry} size={size} />
      {cancelled ? (
        <>
          <Cta
            label="Download and start"
            onGo={() => {
              setCancelled(false);
              downloadAndChat(entry.name);
            }}
          />
          <p className="fr-note">
            Download cancelled. You can choose another model in{" "}
            <button type="button" className="link" data-testid="first-run.cancelled.open-models" onClick={() => openSettings("models", true)}>
              Settings › Models
            </button>
            .
          </p>
        </>
      ) : (
        <Cta label="Download and start" onGo={() => downloadAndChat(entry.name)} link="Choose another model" onLink={() => openSettings("models", true)} />
      )}
    </Shell>
  );
}

const sentence = (words: string): { sub?: string } => (words === "" ? {} : { sub: `${words.charAt(0).toUpperCase()}${words.slice(1)}.` });

export function foundWords(v: Pick<Verdict, "k" | "label" | "detail"> | undefined, cpu = false): { title: string; sub?: string } {
  if (v?.k === "no") return { title: "Choose another model", ...sentence(v.detail) };
  if (cpu && v?.k === "gpu") return { title: "Ready to chat", ...sentence(v.label) };
  return { title: "Ready to chat" };
}

const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export function sourcesLine(s: Pick<State, "models" | "runtime">): string {
  const chat = chatModels(s.models ?? []);
  const files = chat.filter((m) => m.runtime === "llama-server").length;
  const ollama = chat.length - files;
  if (files > 0 && ollama > 0) return `Ollama · ${counted(ollama, "chat model")} · ${counted(files, "model file")}`;
  if (files > 0) return `Model files · ${counted(files, "chat model")}`;
  return `${s.runtime?.state === "ready" ? "Ollama" : "Model files"} · ${counted(ollama, "chat model")}`;
}

function Found() {
  const line = useStore(sourcesLine);
  const picked = useStore((s) => pickedModel(s.models));
  const tag = useStore((s) => s.model ?? picked?.name);
  const cpu = useStore((s) => noGpu(s.gpu));
  const fresh = useStore(s => rowOf(s, tag));
  const phase = useStore(s => phaseOf(s.fitTable, rowOf(s, tag)));
  const unreadable = useStore((s) => (fresh === undefined ? unreadDetail(s.fitTable) : undefined));
  const [asking, ask] = useState(false);
  const retry = () => {
    ask(true);
    void checkMemoryAgain().finally(() => ask(false));
  };
  const words = fresh !== undefined ? foundWords(verdictOf(fresh), cpu) : { title: phase === "checking" ? "Checking memory" : "Couldn't check memory", ...(unreadable === undefined ? {} : { sub: unreadWords(unreadable) }) };
  const dot = fresh === undefined ? (phase === "checking" || asking ? "run" : "warn") : fresh.verdict === "refuse" ? "err" : "ok";
  return (
    <Shell
      st={
        <>
          <span className={`dot ${dot}`} />
          {line}
        </>
      }
      title={words.title}
      sub={words.sub}
      why={unreadable}
      wait
    >
      {tag !== undefined ? <RecCard tag={tag} have /> : null}
      {fresh?.verdict === "refuse" ? (
        <Cta label="Choose a model" onGo={() => finishFirstRun("models")} link="Start chatting anyway" onLink={startChat} />
      ) : unreadable !== undefined ? (
        <Cta label="Retry" onGo={retry} link="Start chatting" onLink={startChat} />
      ) : (
        <Cta label="Start chatting" onGo={startChat} link="Change defaults in Settings" onLink={() => finishFirstRun("general")} />
      )}
    </Shell>
  );
}

function NoOllama() {
  const rt = useStore(rtOfState);
  const baseUrl = useStore((s) => s.runtime?.baseUrl);
  const detail = useStore((s) => s.runtime?.detail);
  const failure = useStore((s) => s.runtime?.failure);
  const note = useStore(ownCopyNote);
  const computerOnly = useStore((s) => s.unavailable["runtime.retry"] === true);
  const useOwn = useStore(canUseOwn) && (rt === "wrong" || rt === "missing");
  const own = note !== "";
  const around = own ? `${note} ` : "";
  const port = portOf(baseUrl);
  const [title, st, sub]: [string, string, string | undefined] =
    rt === "wrong"
      ? [PORT_TAKEN, "Ollama", PORT_TAKEN_BODY]
      : rt === "stopped"
        ? [own ? OWN_STOPPED : "Ollama is stopped", "Ollama", own ? OWN_STOPPED_BODY : "Start Ollama, then press Retry."]
        : rt === "error"
          ? [failWords(failure).title, "Ollama", underTitle(detail, failure)]
          : ["Ollama isn't installed", "Ollama", `${around}${computerOnly ? "On the computer, install" : "Install"} Ollama from ollama.com, then press Retry.`];
  return (
    <Shell
      st={
        <>
          <span className={`dot ${rt === "error" ? "err" : "warn"}`} />
          {st}
        </>
      }
      title={title}
      sub={sub}
      why={rt === "error" ? failWhy(detail, failure) : rt === "wrong" ? `Another program answers on localhost:${port}.` : undefined}
    >
      {rt === "error" && computerOnly ? <p className="fr-note na">Gates Local can't fix this from here. On the computer, press Retry in Gates Local.</p> : null}
      {useOwn ? (
        <Cta label="Use Gates Local's Ollama" onGo={() => openSettings("runtime", false, true)} link="Retry" onLink={() => void recheckRuntime()} />
      ) : (
        <Cta label="Retry" onGo={() => void recheckRuntime()} link="Settings" onLink={() => finishFirstRun("runtime")} />
      )}
      {rt === "wrong" || computerOnly ? null : (
        <p className="fr-note">
          Or use{" "}
          <button type="button" className="link" data-testid="first-run.model-files" onClick={() => finishFirstRun("runtime")}>
            a folder of model files
          </button>{" "}
          you already have.
        </p>
      )}
    </Shell>
  );
}

function Connecting() {
  const stuck = useStillConnecting(true);
  return (
    <Shell st={<span className="dot run" />} title={stuck === undefined ? CONNECTING : STILL_CONNECTING} sub={stuck}>
      {stuck === undefined ? null : <Cta label="Reload window" onGo={reloadWindow} />}
    </Shell>
  );
}

function NoList() {
  return (
    <Shell st={<><span className="dot warn" />Ollama</>} title="Couldn't list your models">
      <Cta label="Retry" onGo={() => void recheckRuntime()} link="Settings" onLink={() => finishFirstRun("runtime")} />
    </Shell>
  );
}

export { installStep, installWords };

function Waiting({ installing }: { installing: boolean }) {
  const none = useStore(unread);
  const install = useStore((s) => s.runtime?.install);
  const { stalled, words, retry } = useInstallStall(installing ? install : undefined);
  const own = useStore((s) => s.runtime?.state === "starting" && s.runtime.owner === "app");
  const next = useStore(recommendedEntry);
  const unlisted = useAfter(SLOW_MS, useStore((s) => rtOf(s) === "ready") ? "list" : null);
  if (none) return <Connecting />;
  if (unlisted) return <NoList />;
  return (
    <Shell
      st={
        <>
          <span className={stalled ? "dot warn" : "dot run"} />
          {stalled ? STALLED : installing ? installStep(install) : own ? "Starting Ollama" : <span>Looking for Ollama<Looked /></span>}
        </>
      }
      title={installing ? INSTALL_TITLE : "Starting up"}
      sub={installing && words !== undefined ? <span className="fig">{words}</span> : undefined}
    >
      {installing ? (
        <>
          {stalled ? (
            <Cta label="Retry" onGo={retry} link="Start chatting" onLink={startChat} />
          ) : (
            <Cta label="Start chatting" onGo={startChat} link="Settings" onLink={() => finishFirstRun("general")} />
          )}
          {next === undefined ? null : (
            <p className="fr-note" data-testid="first-run.next-model">
              Next: {next.label} · <span className="fig">{gb(next.downloadBytes)}</span> download
            </p>
          )}
          <p className="fr-note">You can type now; replies start once the engine and a first model are in.</p>
        </>
      ) : null}
    </Shell>
  );
}

const WHOLE_WAIT_MS = 1000;

function screenModel(s: State): string | undefined {
  if (s.models === undefined) return undefined;
  return s.models.some(canChat) ? (s.model ?? pickedModel(s.models)?.name) : recommendedEntry(s)?.name;
}

function inHand(s: State): boolean {
  if (chatBlockedReason(s.models, undefined) !== undefined || s.unavailable["models.pull"] === true) return true;
  if (s.catalog === undefined) return false;
  const tag = screenModel(s);
  // why: a list read before the runtime answered carries no fit and no pick; the next one does
  if (tag === undefined) return s.catalog === NA || s.models?.some(canChat) === true || s.catalog.some((c) => c.fit !== undefined);
  return phaseOf(s.fitTable, rowOf(s, tag)) !== "checking";
}

export function FirstRun() {
  const rt = useStore(rtOfState);
  const boot = useStore(booting);
  const models = useStore((s) => s.models);
  const ready = useStore(inHand);
  // why: an empty models folder gets Ollama's screen, since a first download needs Ollama
  const files = useStore((s) => usableOf(s) && s.models?.some(canChat) === true);
  const known = !boot && (rt === "ready" || files) && models !== undefined;
  // why: after this long the screen shows without the slow read; shown and left keep what it drew
  const waited = useAfter(WHOLE_WAIT_MS, known && !ready ? "wait" : null);
  const [shown, setShown] = useState(false);
  const [left, setLeft] = useState(false);
  if (known && (ready || waited) && !shown) setShown(true);
  const placeholders = !left && (boot || (known && !shown && !ready && !waited));
  if (!placeholders && !left) setLeft(true);
  if (placeholders) return <FirstRunLoading />;
  if (known) return !shown && !ready && !waited ? <Connecting /> : models.some(canChat) ? <Found /> : <NoModels />;
  if (rt === "offline") return <Connecting />;
  if (rt === "missing" || rt === "stopped" || rt === "wrong" || rt === "error") return <NoOllama />;
  return <Waiting installing={rt === "installing"} />;
}
