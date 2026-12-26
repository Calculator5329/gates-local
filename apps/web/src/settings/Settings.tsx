import { type CSSProperties, useRef, useState } from "react";
import { type Accent, type ImageSetupProgress, type ImageStatus, type ShellStatus, type Source, type Theme, cardBytes, MIN_ROOM } from "@gates-local/contracts";
import { imageFailure, said } from "../lib/words/image-failure.ts";
import { PORT_TAKEN_SHORT, STALLED, failWhy, failWords, installStep, portOf, rtInfo, rtOf, searching, underTitle, useInstallStall } from "../runtime/words.tsx";
import { GpuMemory } from "../fit/FitPanel.tsx";
import { folderWords, gb, noGpu, sourceDetail } from "../lib/words/format.ts";
import { noImageEngine } from "../image/image-choice.ts";
import { handleKey } from "../lib/ui/handles.ts";
import { Icon, type IconId } from "../lib/ui/icons.tsx";
import LibraryImports from "./LibraryImports.tsx";
import Packages from "./Packages.tsx";
import { ModelsPage } from "../models/Models.tsx";
import { addSource, canOpenFolder, checkImageStatus, folderDialog, openDataFolder, openSettings, recheckRuntime, refreshSource, removeSource, resetSettings, saveImageFolder, startImageSetup, updateSettings } from "../lib/session/index.ts";
import { NA, setState, useStore } from "../lib/store/store.ts";
import { CopyButton, PathText, Status } from "../lib/ui/settings-controls.tsx";
import { type LibraryTool, libraryToolCanUse } from "../lib/words/settings-rules.ts";
import { COMPUTER_ONLY, Fail, Grp, Head, Na, Row, Seg2, Skel, useAct, useOutside, walk } from "../lib/ui/settings-ui.tsx";
import { Updates } from "../updates/SettingsUpdates.tsx";
import Instructions from "./Instructions.tsx";
import { ModelFiles } from "./ModelFiles.tsx";
import type { RESET_SETTINGS } from "./settings.ts";
import { VoiceSettings } from "../voice/VoiceSettings.tsx";
import { closeTip } from "../lib/ui/ui.tsx";
import { focusFirstOf, focusOnDraw, requestFocus } from "../lib/ui/kit/focus.ts";


const THEMES: readonly (readonly [Theme, string])[] = [
  ["dark", "Dark"],
  ["light", "Light"],
  ["system", "System"],
];

const ACCENTS: readonly (readonly [Accent, string])[] = [
  ["neutral", "Neutral"],
  ["green", "Green"],
  ["blue", "Blue"],
  ["violet", "Violet"],
  ["amber", "Amber"],
  ["red", "Red"],
];

function Swatches({ value, onPick }: { value: Accent | undefined; onPick: (a: Accent) => void }) {
  return (
    <span className="swatches" role="group" aria-label="Accent">
      {ACCENTS.map(([a, name]) => (
        <button key={a} type="button" className="swatch" data-testid={`settings.appearance.accent-${a}`} aria-label={name} aria-pressed={a === value} data-tip={name} style={{ "--sw": a === "neutral" ? "var(--foreground)" : `var(--accent-${a})` } as CSSProperties} onClick={() => onPick(a)} />
      ))}
    </span>
  );
}

function General() {
  const settings = useStore((s) => s.settings);
  const unavailable = useStore((s) => s.unavailable["settings.update"] === true);
  const current = settings === NA ? undefined : settings;
  const [themeErr, runTheme] = useAct();
  const [accentErr, runAccent] = useAct();
  return (
    <>
      <Head title="General" />
      {settings === NA || unavailable ? null : (
        <Grp title="Appearance">
          <Row label="Theme" err={themeErr}>
            <Seg2 label="Theme" handle="theme" value={current?.theme} options={THEMES} onPick={(t) => void runTheme(updateSettings({ theme: t }))} />
          </Row>
          <Row label="Accent" err={accentErr}>
            <Swatches value={current === undefined ? undefined : (current.accent ?? "neutral")} onPick={(a) => void runAccent(updateSettings({ accent: a }))} />
          </Row>
        </Grp>
      )}
      <Updates />
      <VoiceSettings />
    </>
  );
}

function Runtime() {
  const conn = useStore((s) => s.conn);
  const runtime = useStore((s) => s.runtime);
  const confirm = useStore((s) => s.ownerConfirm);
  const settings = useStore((s) => s.settings);
  const fileModels = useStore((s) => (s.models ?? []).some((m) => m.runtime === "llama-server"));
  const rt = rtOf({ conn, runtime });
  const info = rtInfo({ conn, runtime, settings });
  const port = portOf(runtime?.baseUrl);
  const app = runtime?.owner === "app";
  const stall = useInstallStall(rt === "installing" ? runtime?.install : undefined);
  const words = rt === "installing" ? stall.words : undefined;
  const stat =
    rt === "ready" ? "Running" : rt === "installing" ? (stall.stalled ? STALLED : installStep(runtime?.install)) : rt === "starting" ? (searching({ runtime }) ? "Looking" : "Starting") : rt === "missing" ? "Not installed" : rt === "wrong" ? PORT_TAKEN_SHORT : rt === "offline" ? "Reconnecting" : rt === "stopped" ? "Stopped" : failWords(runtime?.failure).stat;
  const statD =
    rt === "ready"
      ? app
        ? "Gates Local's own Ollama. It starts and stops with the app."
        : "The Ollama your computer runs. It keeps running when you quit Gates Local."
      : rt === "installing"
        ? words === undefined ? "Gates Local's own Ollama." : <span className="fig">{words}</span>
        : rt === "starting"
          ? "Waiting for Ollama to answer."
          : rt === "missing"
            ? runtime?.noAppCopy === true
              ? (runtime.detail ?? info.tip)
              : runtime?.modelFiles === true
                ? fileModels ? "No Ollama is installed. Your model files still run; downloads need Ollama." : "No Ollama is installed."
                : "No Ollama is installed. Gates Local can install its own."
            : rt === "wrong"
              ? `Something other than Ollama answers on port ${port}.`
              : <span data-why={failWhy(runtime?.detail, runtime?.failure)}>{underTitle(runtime?.detail, runtime?.failure) ?? info.tip}</span>;
  const canSwitch = settings !== NA && settings !== undefined;
  const ownCopy = rt === "ready" || !canSwitch ? app : settings.runtimeMode === "app";
  const nothingToSwitchTo = !ownCopy && runtime?.noAppCopy === true;
  const [err, run] = useAct();
  const [openErr, runOpen] = useAct();
  const folders = folderWords();
  const folder = window.gatesLocal === undefined || (app && runtime?.state === "ready") ? runtime?.modelsDir : undefined;
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const noRetry = useStore((s) => s.unavailable["runtime.retry"] === true);
  const switchable =!locked && !nothingToSwitchTo && canSwitch && rt !== "installing" && rt !== "starting" && rt !== "offline";
  return (
    <>
      <Head title="Runtime" />
      <Grp>
        <Row label={<Status dot={info.dot}>{runtime?.modelFiles === true && rt !== "ready" ? `Ollama · ${stat}` : stat}</Status>} desc={statD} err={err}>
          {(rt === "error" || stall.stalled) && !noRetry ? (
            <button type="button" className="btn outline" data-testid="settings.runtime.retry" onClick={() => (stall.stalled ? stall.retry() : void recheckRuntime())}>
              Retry
            </button>
          ) : null}
          {switchable ? (
            <button type="button" className={`btn outline${confirm ? " pressed" : ""}`} data-testid="settings.runtime.switch" aria-expanded={confirm} onClick={() => setState({ ownerConfirm: !confirm })}>
              {ownCopy ? "Use the system Ollama" : "Use Gates Local's Ollama"}
            </button>
          ) : null}
        </Row>
        {nothingToSwitchTo ? <Row label="Gates Local's own Ollama" desc="Not available on this computer." /> : null}
        {switchable && confirm ? (
          <div className="cfm" role="group" aria-label="Confirm switch">
            {ownCopy ? (
              <>
                <b>Go back to the system Ollama?</b>
                <ul>
                  <li>The model in use stops and has to load again. Chats pause for a few seconds.</li>
                  <li>
                    The system Ollama reads its own folder, <span className="mono">{folders.models}</span>. Models you downloaded here stay in <span className="mono">{folders.appModels}</span>.
                  </li>
                  <li>
                    Gates Local's own Ollama stays in <span className="mono">{folders.appCopy}</span> until you remove it.
                  </li>
                </ul>
              </>
            ) : (
              <>
                <b>Use Gates Local's own Ollama?</b>
                <ul>
                  <li>It starts when Gates Local starts and stops when you quit.</li>
                  <li>Installing downloads Ollama. The model in use has to load again, and chats pause for about a minute while it installs and starts.</li>
                  <li>It keeps its own models, so a model you want there downloads again. Your models stay where they are.</li>
                  <li>
                    Ollama goes in <span className="mono">{folders.appCopy}</span>, its models in <span className="mono">{folders.appModels}</span>. Yours are in <span className="mono">{folders.models}</span>.
                  </li>
                  <li>The system Ollama keeps running for other apps.</li>
                </ul>
              </>
            )}
            <div className="ca">
              <button type="button" className="btn ghost" data-testid="settings.runtime.switch-cancel" onClick={() => setState({ ownerConfirm: false })}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                data-testid="settings.runtime.switch-confirm"
                onClick={() => {
                  setState({ ownerConfirm: false });
                  void run(updateSettings({ runtimeMode: ownCopy ? "system" : "app" }));
                }}
              >
                {ownCopy ? "Switch" : "Install and switch"}
              </button>
            </div>
          </div>
        ) : null}
        {runtime?.baseUrl === undefined ? null : (
          <Row label="Ollama address" desc={<span className="mono">{runtime.baseUrl.replace(/^https?:\/\//, "")}</span>}>
            <CopyButton text={runtime.baseUrl} label="Copy Ollama address" handle="ollama-address" />
          </Row>
        )}
        {folder === undefined ? null : (
          <Row
            label="Models folder"
            desc={<PathText path={folder} />}
            err={openErr}
          >
            {folder !== undefined && canOpenFolder() ? (
              <button type="button" className="btn outline" data-testid="settings.runtime.open-models-folder" aria-label="Open models folder" onClick={() => void runOpen(window.gatesLocal?.openModelsFolder?.() ?? Promise.resolve(null))}>
                Open
              </button>
            ) : null}
            <CopyButton text={folder} label="Copy models folder path" handle="models-folder" />
          </Row>
        )}
        <ModelFiles />
      </Grp>
    </>
  );
}

interface ToolState {
  readonly word: string;
  readonly dot: string;
  readonly dim?: boolean;
  readonly go?: () => void;
}

function ToolRow({ tool, name, desc, state }: { tool: LibraryTool | "write"; name: string; desc: string; state: ToolState }) {
  const cls = `srow tool${state.dim === true ? " dim" : ""}`;
  const inner = (
    <>
      <span className="sl">
        <b>{name}</b>
        <span className="d">{desc}</span>
      </span>
      <span className="sv">
        <Status dot={state.dot}>{state.word}</Status>
        {state.go === undefined ? null : <Icon id="right" cls="s14" />}
      </span>
    </>
  );
  return state.go === undefined ? (
    <div className={cls}>{inner}</div>
  ) : (
    <button type="button" className={cls} data-testid={`settings.tools.open-${tool}`} onClick={state.go}>
      {inner}
    </button>
  );
}

const quiet = (word: string): ToolState => ({ word, dot: "off", dim: true });

function libraryTool(on: boolean, sources: readonly Source[] | "na" | undefined, tool: LibraryTool, missing: string): ToolState {
  if (!on) return quiet("Turned off");
  if (sources === undefined) return { word: "Checking", dot: "run" };
  if (sources === NA) return quiet("Not available");
  return { ...(libraryToolCanUse(tool, sources) ? { word: "Ready", dot: "ok" } : quiet(sources.length === 0 ? "Library empty" : missing)), go: () => openSettings("library") };
}

// why: commands run in the chat's own folder, so an empty Library does not stop them
function runTool(on: boolean, shell: ShellStatus | "na" | undefined): ToolState {
  if (!on) return quiet("Turned off");
  if (shell === undefined) return { word: "Checking", dot: "run" };
  if (shell === NA) return quiet("Not available");
  if (shell.state === "off") return quiet(shell.word ?? "Not available");
  return shell.word !== undefined ? { word: shell.word, dot: "warn" } : { word: "Ready", dot: "ok" };
}

function Tools() {
  const settings = useStore((s) => s.settings);
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const sources = useStore((s) => s.sources);
  const status = useStore((s) => s.imageStatus);
  const none = useStore(noImageEngine);
  const [err, run] = useAct();
  const on = settings === NA || settings?.tools === true;
  const windows = /\bWindows\b/.test(navigator.userAgent);
  const shell = useStore((s) => s.shellStatus);
  const [imageErr, runImage] = useAct();
  const image = imageFace(status);
  const presets = useStore((s) => s.imagePresets);
  const runnable = presets !== NA && presets !== undefined && presets.presets.length > 0 && presets.noGpu === undefined;
  const imageTool = settings !== NA && settings !== undefined && (settings.imageTool ?? (settings.imageGen && runnable));
  const fixIt = <button type="button" className="link" data-go="images" data-testid="settings.tools.image-setup" tabIndex={on ? undefined : -1} onClick={() => openSettings("images")}>Image generation</button>;
  // why: with no engine, Image generation has only the ComfyUI address, no Generate images switch
  const onWhy = settings === NA || settings?.imageGen !== true ? none ? <>Needs ComfyUI: set its address in {fixIt}.</> : <>Needs Generate images, in {fixIt}.</>
    : status === NA ? "Not available in this build."
    : !image.usable ? <>ComfyUI: {image.word}. Set it up in {fixIt}.</>
    : null;
  const imageWhy = on ? onWhy : "Needs the switch above.";
  return (
    <>
      <Head title="Tools" />
      <Grp title="Tools" action={settings === NA || settings === undefined ? undefined
        : locked ? <Status dot={on ? "ok" : "off"}>{on ? "On" : "Off"}</Status>
        : <button type="button" className="switch" role="switch" data-testid="settings.tools.enable" aria-checked={on} aria-label="Let the model use tools" data-tip="Use tools" onClick={() => void run(updateSettings({ tools: !on }))} />}>
        <ToolRow tool="read" name="Read files" desc="Reads the folders and files in your Library. It can't change them." state={libraryTool(on, sources, "read", "No folders or files")} />
        <ToolRow tool="write" name="Write files" desc="Makes and edits files in this chat's own folder. They reach your computer when you save or apply them." state={on ? { word: "Ready", dot: "ok" } : quiet("Turned off")} />
        {windows ? (
          <ToolRow tool="query" name="Query databases" desc="Looks things up in a copy of the SQLite databases in your Library." state={libraryTool(on, sources, "query", "No databases")} />
        ) : (
          <ToolRow tool="run" name="Run commands" desc="Runs Linux commands in this chat's folder, in a sandbox that sees your Library read-only, with no home folder and no network." state={runTool(on, shell)} />
        )}
        <div className={`srow tool${imageWhy === null ? "" : " dim"}`} data-tool="images">
          <span className="sl">
            <b>Make images</b>
            <span className="d"><span className="steady">
              <span aria-hidden={on}>Needs the switch above.</span>
              <span aria-hidden={!on}>{onWhy ?? "It can make a picture with the image model picked in the message box."}</span>
            </span></span>
            <Fail err={imageErr} />
          </span>
          <span className="sv">
            {settings === NA ? null
              : locked ? <Status dot={imageTool && imageWhy === null ? "ok" : "off"}>{imageTool ? "On" : "Off"}</Status>
              : <button type="button" className="switch" role="switch" data-testid="settings.tools.make-images" aria-checked={imageTool} aria-label="Make images" disabled={imageWhy !== null} onClick={() => void runImage(updateSettings({ imageTool: !imageTool }))} />}
          </span>
        </div>
      </Grp>
      <Fail err={err} line />
    </>
  );
}

const setupUrl = (userAgent: string) =>
  `https://github.com/Calculator5329/gates-local/blob/main/docs/setup/${/\bWindows\b/.test(userAgent) ? "windows" : "linux"}.md#4-optional-image-generation-with-comfyui`;

const SetupLink = () => (
  <a className="btn outline" href={setupUrl(navigator.userAgent)} data-testid="settings.images.setup-guide" target="_blank" rel="noreferrer noopener">
    How to set up
  </a>
);

export function setupSize(download: number, need: number | undefined): string {
  return need === undefined || need <= download ? gb(download) : `${gb(download)} download · ${gb(need)} on disk`;
}

export const addressBelow = (why: string): string => why.replace(/set its address in Settings\.$/, "set its address below.");

const SETUP_STEP: Record<ImageSetupProgress["step"], string> = {
  engine: "Downloading the image engine",
  starting: "Starting the image engine",
  model: "Downloading the image model",
  done: "Images are set up",
  error: "Setup stopped",
};

function ImageSetUp() {
  const setup = useStore((s) => s.imageSetup);
  const canSetUp = useStore((s) => s.unavailable["image.setup"] !== true);
  const [err, run] = useAct();
  if (setup?.why !== undefined || !canSetUp) {
    return (
      <Row label="Set up images" desc={setup?.why === undefined ? undefined : addressBelow(setup.why)}>
        <SetupLink />
      </Row>
    );
  }
  const progress = setup?.progress;
  const running = progress !== undefined && progress.step !== "done" && progress.step !== "error";
  const total = setup === undefined ? undefined : (setup.engine !== undefined && !setup.engine.installed ? setup.engine.bytes : 0) + (setup.model?.bytes ?? 0);
  const short = setup?.freeBytes !== undefined && setup.needBytes !== undefined && setup.freeBytes < setup.needBytes;
  const desc = running || progress?.step === "error" ? SETUP_STEP[progress.step]
    : short ? `Needs ${gb(setup.needBytes!)} free; ${gb(setup.freeBytes!)} is free.`
    : setup?.cpu !== undefined ? `No GPU: a picture takes ${Math.round(setup.cpu.low / 60)} to ${Math.round(setup.cpu.high / 60)} minutes.`
    : undefined;
  const go = async () => {
    if (await run(updateSettings({ imageGen: true }))) await run(startImageSetup().then(said));
  };
  const size = (
    <span className="mono setup-size" data-testid="settings.images.setup-size">
      {total === undefined ? <Skel w="4em" /> : running ? `${gb(progress.completedBytes)} of ${gb(total)}` : setupSize(total, setup?.needBytes)}
    </span>
  );
  return (
    <Row label={setup?.model?.name ?? <Skel w="9em" />} desc={<>{desc}{size}</>} err={err ?? (progress?.step === "error" ? progress.message ?? null : null)} busy={setup === undefined}>
      <button type="button" className="btn" data-testid="settings.images.set-up" disabled={setup === undefined || running || short} onClick={() => void go()}>
        <span className="steady">
          <span aria-hidden={running}>{progress?.step === "error" ? "Try again" : "Set up images"}</span>
          <span aria-hidden={!running}>Setting up…</span>
        </span>
      </button>
    </Row>
  );
}

function CardBuild() {
  const setup = useStore((s) => s.imageSetup);
  const [err, run] = useAct();
  const progress = setup?.progress?.toCard === true ? setup.progress : undefined;
  const running = progress !== undefined && progress.step !== "done" && progress.step !== "error";
  if (setup === undefined || progress?.step === "done" || (setup.toCard !== true && !running)) return null;
  const total = running ? progress.totalBytes : (setup.engine !== undefined && !setup.engine.installed ? setup.engine.bytes : 0) + (setup.model?.bytes ?? 0);
  const short = setup.freeBytes !== undefined && setup.needBytes !== undefined && setup.freeBytes < setup.needBytes;
  const desc = progress !== undefined ? SETUP_STEP[progress.step]
    : short ? `Needs ${gb(setup.needBytes!)} free; ${gb(setup.freeBytes!)} is free.`
    : "This computer has a graphics card now.";
  const size = (
    <span className="mono setup-size" data-testid="settings.images.card-size">
      {running ? `${gb(progress.completedBytes)} of ${gb(total)}` : setupSize(total, setup.needBytes)}
    </span>
  );
  return (
    <Row label="Pictures run on the processor" desc={<>{desc}{size}</>} err={err ?? (progress?.step === "error" && progress.message !== undefined ? imageFailure("set up images", progress.message).message : null)}>
      <button type="button" className="btn" data-testid="settings.images.use-card" disabled={running || short} onClick={() => void run(startImageSetup().then(said))}>
        <span className="steady">
          <span aria-hidden={running}>{progress?.step === "error" ? "Try again" : "Use the card"}</span>
          <span aria-hidden={!running}>Setting up…</span>
        </span>
      </button>
    </Row>
  );
}

function imageFace(status: ImageStatus | "na" | undefined) {
  const state = status === undefined || status === NA || status.state === "off" ? "checking" : status.state;
  const set = status !== undefined && status !== NA && status.addressSet === true;
  const mine = status !== undefined && status !== NA && status.owner === "app";
  const own = status !== undefined && status !== NA && status.own === true;
  const word = { checking: "Checking", missing: set ? "Not running" : "Not connected", stopped: own ? "Ready" : "Found", starting: "Starting", ready: mine ? "Running" : "Connected", busy: "Making an image", error: "Something went wrong" }[state];
  const usable = state === "ready" || state === "busy" || state === "stopped";
  return { state, word, usable, dot: usable ? "ok" : state === "error" ? "err" : state === "missing" ? "warn" : "run" };
}

function ImageState({ address }: { address: string }) {
  const status = useStore((s) => s.imageStatus);
  const [err, run] = useAct();
  if (status === NA) return null;
  const { state, word, dot } = imageFace(status);
  const desc =
    state === "stopped"
        ? "It starts when a chat asks for an image."
        : state === "error"
          ? (status?.detail ?? "ComfyUI reported a problem.")
          : undefined;
  return (
    <Row label={<Status dot={dot}>{word}</Status>} desc={desc} err={err}>
      {state === "error" ? (
        <button type="button" className="btn outline" data-testid="settings.images.retry" onClick={() => void run(checkImageStatus())}>
          Retry
        </button>
      ) : state === "ready" || state === "busy" ? (
        <a className="btn outline" href={status?.baseUrl ?? address} data-testid="settings.images.open-comfyui" target="_blank" rel="noreferrer noopener">
          Open
        </a>
      ) : null}
    </Row>
  );
}

const UNLOADS = "The chat model unloads while an image renders.";

function Images() {
  const settings = useStore((s) => s.settings);
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const status = useStore((s) => s.imageStatus);
  const [url, setUrl] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [genErr, runGen] = useAct();
  const [urlErr, runUrl] = useAct();
  const none = useStore(noImageEngine);
  const unloads = useStore((s) => s.imagePresets !== undefined && s.imagePresets !== NA && s.imagePresets.unloadsChat === true);
  const could = useStore((s) => s.gpu !== undefined && s.gpu !== NA && s.gpu.vendor === "nvidia" && s.gpu.totalBytes !== undefined && cardBytes(s.gpu.totalBytes) >= MIN_ROOM);
  const listed = useStore((s) => s.imagePresets !== undefined);
  const [room] = useState(() => could && !listed);
  const on =settings !== NA && settings?.imageGen === true;
  const comfy = settings === NA ? undefined : settings?.comfyUrl;
  const address = (status !== undefined && status !== NA ? status.baseUrl : undefined) ?? comfy ?? "http://127.0.0.1:8188";
  const save = async (): Promise<boolean> => {
    if (url === null) return true;
    const ok = await runUrl(updateSettings({ comfyUrl: url.trim() === "" ? null : url.trim() }));
    if (ok) setUrl(null);
    return ok;
  };
  const test = async () => {
    setTesting(true);
    if (await save()) await runUrl(checkImageStatus());
    setTesting(false);
  };
  const addressRow = locked ? null : (
    <Row label="ComfyUI address" err={urlErr}>
      <input className="inp" data-testid="settings.images.address" aria-label="ComfyUI address" placeholder="http://127.0.0.1:8188" value={url ?? comfy ?? ""} onChange={(e) => setUrl(e.target.value)} onBlur={() => void save()} />
      <button type="button" className="btn outline" data-testid="settings.images.test-connection" disabled={testing} onClick={() => void test()}>
        <span className="steady">
          <span aria-hidden={testing}>Test connection</span>
          <span aria-hidden={!testing}>Testing…</span>
        </span>
      </button>
    </Row>
  );
  if (none && !locked && settings !== NA && settings !== undefined) {
    return (
      <>
        <Head title="Image generation" />
        <Grp>
          <ImageSetUp />
        </Grp>
        <Grp title="Connection">{addressRow}</Grp>
      </>
    );
  }
  return (
    <>
      <Head title="Image generation" />
      {settings === NA || settings === undefined ? null : (
        <Grp>
          <Row label="Generate images" desc={locked ? `${on ? "On" : "Off"}. ${COMPUTER_ONLY}` : unloads ? UNLOADS : room ? <span className="held" aria-hidden="true">{UNLOADS}</span> : undefined} err={genErr}>
            {locked ? null : <button type="button" className="switch" role="switch" data-testid="settings.images.enable" aria-checked={on} aria-label="Generate images" onClick={() => void runGen(updateSettings({ imageGen: !on }))} />}
          </Row>
          {locked ? null : <CardBuild />}
        </Grp>
      )}
      {on ? (
        <Grp title="Connection">
          <ImageState address={address} />
          {addressRow}
          {locked ? null : <ImageFolder />}
        </Grp>
      ) : null}
    </>
  );
}

function ImageFolder() {
  const settings = useStore((s) => s.settings);
  const presets = useStore((s) => s.imagePresets);
  const [value, setValue] = useState<string | null>(null);
  const [err, run] = useAct();
  const saved = settings === NA ? undefined : settings?.imageFolder;
  const disk = presets === NA || presets === undefined ? undefined : presets.disk;
  const dialog = folderDialog();
  const save = async (folder: string | null) => { if (await run(saveImageFolder(folder))) setValue(null); };
  return (
    <>
      <Row label="Download folder" desc="New downloads go here; nothing downloaded moves." err={err}>
        <input className="inp" data-testid="settings.images.folder" aria-label="Image download folder" placeholder={disk?.picked === false && disk.folder !== undefined ? disk.folder : "ComfyUI's model folders"} spellCheck={false} value={value ?? saved ?? ""} onChange={(e) => setValue(e.target.value)} onBlur={() => { if (value !== null) void save(value.trim() === "" ? null : value.trim()); }} />
        {dialog === undefined ? null : (
          <button type="button" className="btn outline" data-testid="settings.images.choose-folder" aria-label="Choose the download folder" data-tip="Choose folder" onClick={() => void dialog(saved ?? disk?.folder).then((picked) => picked === null ? undefined : save(picked)).catch(() => undefined)}>
            <Icon id="folder" />
          </button>
        )}
      </Row>
      {disk?.line === undefined ? null : (
        <Row label="Add to extra_model_paths.yaml" desc={<code className="mono yaml-line" data-testid="settings.images.folder-line">{disk.line}</code>}>
          <CopyButton text={disk.line} label="Copy the line" handle="image-folder-line" />
        </Row>
      )}
    </>
  );
}

type SourceKind = Source["kind"];

const ADD_WORDS: Record<SourceKind, { noun: string; hint: string }> = {
  folder: { noun: "folder", hint: "~/docs" },
  file: { noun: "file", hint: "~/notes/todo.md" },
  sqlite: { noun: "database", hint: "~/docs/library.db" },
};

const KIND_ICON: Record<SourceKind, IconId> = { folder: "folder", file: "file", sqlite: "db" };

export const copiedFrom = (key: string, at: number) =>
  `Copied from ${key.replace(/^https:\/\/github\.com\//i, "").replace(/\.git\/?$|\/$/g, "")} on ${new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;

const focusFirstItem = focusFirstOf("[role=menuitem]");

function SourceRow({ src }: { src: Source }) {
  const locked = useStore((s) => s.unavailable["sources.remove"] === true);
  const [open, setOpen] = useState(false);
  const [err, run] = useAct();
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const name = src.label || src.path;
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };
  useOutside(box, open, () => close(false));
  const broken = src.state === "error";
  const detail = broken ? "Unavailable" : sourceDetail(src);
  return (
    <div className="srow src">
      <Icon id={KIND_ICON[src.kind]} cls="src-ic" />
      <div className="sl">
        <b>{name}</b>
        {src.managed ? <span className="d">{src.managed.kind === "sample" ? "Sample database" : copiedFrom(src.managed.key, src.addedAt)}</span> : src.label && src.label !== src.path ? <span className="d"><PathText path={src.path} /></span> : null}
        {broken ? <span className="act-err">{sourceDetail(src)}</span> : null}
        <Fail err={err} />
      </div>
      <div className="sv">
        {detail === "" ? null : <span className="src-d">{detail}</span>}
        {locked ? null : (
          <div className="mp-acts" data-testid={`settings.source.actions-${handleKey(src.id)}`} ref={box} onKeyDown={(e) => open && walk(e, box.current, "[role=menuitem]", close)}>
            <button ref={btn} type="button" className={`mp-kebab${open ? " on" : ""}`} data-testid={`settings.source.more-${handleKey(src.id)}`} aria-label={`More for ${name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Icon id="more" />
            </button>
            {open ? (
              <div className="mp-menu src-menu" role="menu" ref={focusFirstItem}>
                {src.kind === "sqlite" || broken ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="mp-mi"
                    data-testid={`settings.source.refresh-${handleKey(src.id)}`}
                    onClick={() => {
                      close();
                      void run(refreshSource(src.id));
                    }}
                  >
                    Refresh
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className="mp-mi danger"
                  data-testid={`settings.source.remove-${handleKey(src.id)}`}
                  onClick={() => {
                    close();
                    void run(removeSource(src.id));
                  }}
                >
                  Remove
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

// external: a browser cannot hand the page a file's path
function AddRow({ kind, close }: { kind: SourceKind; close: () => void }) {
  const [path, setPath] = useState("");
  const [err, run] = useAct();
  const { noun, hint } = ADD_WORDS[kind];
  return (
    <Row label={`Add a ${noun}`} desc={<span className={err ? "src-help act-err" : "src-help"} role={err ? "alert" : undefined}>{err ?? "Choose a local path to share."}</span>}>
      <input
        ref={focusOnDraw}
        className="inp"
        data-testid={`settings.add-source.path-${kind}`}
        aria-label={`Add a ${noun} path`}
        aria-invalid={err !== null}
        placeholder={hint}
        value={path}
        onChange={(e) => setPath(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
      />
      <button
        type="button"
        className="btn outline"
        data-testid={`settings.add-source.add-${kind}`}
        disabled={path.trim() === ""}
        onClick={() => void run(addSource(kind, path)).then((ok) => ok && close())}
      >
        Add
      </button>
      <button type="button" className="btn outline" data-testid={`settings.add-source.cancel-${kind}`} aria-label="Cancel adding source" data-tip="Cancel" onClick={close}>
        <Icon id="x" />
      </button>
    </Row>
  );
}

function SourceGroup({ title, kinds, items }: { title: string; kinds: readonly SourceKind[]; items: readonly Source[] }) {
  const locked = useStore((s) => s.unavailable["sources.add"] === true);
  const [adding, setAdding] = useState<SourceKind | null>(null);
  const entry = useRef<HTMLDivElement>(null);
  const close = () => {
    const kind = adding;
    closeTip();
    setAdding(null);
    requestFocus(() => entry.current?.querySelector<HTMLButtonElement>(`[data-add="${kind}"]`), { preventScroll: true });
  };
  const action = kinds.map((kind) => (
    <button key={kind} type="button" className="btn outline" data-add={kind} data-testid={`settings.library.add-${kind}`} onClick={() => setAdding(kind)}>
      Add {ADD_WORDS[kind].noun}…
    </button>
  ));
  return (
    <Grp title={title}>
      {items.map((x) => (
        <SourceRow key={x.id} src={x} />
      ))}
      <div className="src-entry" ref={entry}>
        {adding === null ? (
          <Row label={items.length > 0 ? "Add another source" : "No folders or files yet."} desc={<span className="src-help">The model always sees the latest version.</span>}>
            {locked ? <Na>{COMPUTER_ONLY}</Na> : action}
          </Row>
        ) : <AddRow key={adding} kind={adding} close={close} />}
      </div>
    </Grp>
  );
}

function AddDatabase() {
  const locked = useStore((s) => s.unavailable["sources.add"] === true);
  const [adding, setAdding] = useState(false);
  const entry = useRef<HTMLDivElement>(null);
  const close = () => {
    closeTip();
    setAdding(false);
    requestFocus(() => entry.current?.querySelector<HTMLButtonElement>('[data-add="sqlite"]'), { preventScroll: true });
  };
  return (
    <div className="src-entry" ref={entry}>
      {adding ? <AddRow kind="sqlite" close={close} /> : (
        <Row label="Add a database" desc={<span className="src-help">A SQLite file of your own.</span>}>
          {locked ? <Na>{COMPUTER_ONLY}</Na> : (
            <button type="button" className="btn outline" data-add="sqlite" data-testid="settings.library.add-sqlite" onClick={() => setAdding(true)}>
              Add database…
            </button>
          )}
        </Row>
      )}
    </div>
  );
}

function Library() {
  const sources = useStore((s) => s.sources);
  const locked = useStore((s) => s.unavailable["sources.add"] === true);
  const tools = useStore((s) => s.settings === NA || s.settings?.tools === true);
  const list = sources === NA || sources === undefined ? [] : sources;
  const clones = list.filter((x) => x.managed?.kind === "repository");
  return (
    <>
      <Head title="Library">
        {tools ? undefined : (
          <>
            Tools are off, so no chat reads these.{" "}
            <button type="button" className="link" data-testid="settings.library.turn-on-tools" onClick={() => openSettings("tools")}>Turn on Tools</button>
          </>
        )}
      </Head>
      {sources === NA ? null : (
        <>
          <LibraryImports add={<AddDatabase />} clone={!locked} clones={clones.map((x) => <SourceRow key={x.id} src={x} />)} />
          <SourceGroup title="Files and folders" kinds={["folder", "file"]} items={list.filter((x) => x.kind !== "sqlite" && x.managed?.kind !== "repository")} />
        </>
      )}
    </>
  );
}

function DataFolder() {
  const read = useStore((s) => s.dataFolder);
  const path = read ?? (window.gatesLocal?.dataFolder === undefined ? null : undefined);
  const [err, run] = useAct();
  if (path === null) return null;
  if (path === undefined) return <Row label="Data folder" desc={<Skel w="24em" />} busy><Skel w="7em" /></Row>;
  return (
    <Row label="Data folder" desc={<span className="mono">{path}</span>} err={err}>
      <button type="button" className="btn outline" data-testid="settings.advanced.open-data-folder" onClick={() => void run(openDataFolder())}>
        Open folder
      </button>
    </Row>
  );
}

// why: keyed by Reset's own table, so the confirm names what Reset changes and nothing else
const RESET_SAID = {
  theme: ["back", "theme"], accent: ["back", "accent"], defaultModel: ["back", "default model"], defaultNumCtx: ["back", "context"], tools: ["back", "tools"],
  imageGen: ["back", "image generation"], imageChoice: ["back", "image generation"], imageTool: ["back", "image generation"], comfyUrl: ["back", "image generation"], imageFolder: ["back", "image generation"],
  systemPrompt: ["cleared", "shared instructions"], modelSettings: ["cleared", "model instructions", "reply controls"],
  thinking: ["back", "thinking"], updateEveryChange: ["back", "updates"], updateAutomatic: ["back", "updates"], freeOthers: ["back", "freeing other programs' memory"],
  whisperUrl: ["cleared", "speech server"],
} as const satisfies Record<keyof typeof RESET_SETTINGS, readonly ["back" | "cleared", ...string[]]>;

function resetList(how: "back" | "cleared"): string {
  const words = [...new Set(Object.values(RESET_SAID).flatMap((entry) => (entry[0] === how ? entry.slice(1) : [])))];
  const list = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words.join("");
  return list.charAt(0).toUpperCase() + list.slice(1);
}

function ResetSettings() {
  const [asking, setAsking] = useState(false);
  const [err, run] = useAct();
  return (
    <>
      <Row label="Reset settings" desc="Your chats, Library and models stay." err={err}>
        <button type="button" className={`btn outline${asking ? " pressed" : ""}`} data-testid="settings.advanced.reset" aria-expanded={asking} onClick={() => setAsking(!asking)}>
          Reset…
        </button>
      </Row>
      {asking ? (
        <div className="cfm" role="group" aria-label="Confirm reset">
          <b>Reset every setting?</b>
          <ul>
            <li>{resetList("back")} go back to how they started.</li>
            <li>{resetList("cleared")} are cleared.</li>
            <li>Your chats, Library and downloaded models stay.</li>
            <li>Which Ollama Gates Local uses stays as it is.</li>
          </ul>
          <div className="ca">
            <button type="button" className="btn ghost" data-testid="settings.advanced.reset-cancel" onClick={() => setAsking(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn mp-danger"
              data-testid="settings.advanced.reset-confirm"
              onClick={() => {
                setAsking(false);
                void run(resetSettings());
              }}
            >
              Reset
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function FreeOthers() {
  const on = useStore((s) => s.settings !== NA && s.settings?.freeOthers === true);
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const [err, run] = useAct();
  return (
    <Row label="Free other programs' memory" desc="Without asking, when a chat needs it." err={err}>
      {locked ? <Status dot={on ? "ok" : "off"}>{on ? "On" : "Off"}</Status>
        : <button type="button" className="switch" role="switch" data-testid="settings.advanced.free-others" aria-checked={on} aria-label="Free other programs' memory without asking" onClick={() => void run(updateSettings({ freeOthers: !on }))} />}
    </Row>
  );
}

function Advanced() {
  const cpu = useStore((s) => noGpu(s.gpu));
  const canReset = useStore((s) => s.settings !== NA && s.unavailable["settings.update"] !== true);
  return (
    <>
      <Head title="Advanced" />
      <Grp title={cpu ? "System memory" : "GPU memory"}>
        <GpuMemory />
        {cpu ? null : <FreeOthers />}
      </Grp>
      <Grp>
        <DataFolder />
        {canReset ? <ResetSettings /> : null}
      </Grp>
    </>
  );
}

type Shortcut = readonly [string, readonly string[]];
const SHORTCUTS: readonly (readonly [string, readonly Shortcut[]])[] = [
  [
    "Navigation",
    [
      ["New thread", ["Ctrl", "N"]],
      ["Search threads", ["Ctrl", "K"]],
      ["Choose a model", ["Ctrl", "M"]],
      ["Settings", ["Ctrl", ","]],
      ["Open or close Pictures", ["Ctrl", "Shift", "P"]],
      ["Close a menu or Settings", ["Esc"]],
      ["Open a thread's menu", ["Shift", "F10"]],
    ],
  ],
  [
    "Chat",
    [
      ["Send", ["Enter"]],
      ["New line", ["Shift", "Enter"]],
      ["Start or stop dictation", ["Ctrl", "Shift", "Space"]],
      ["Cancel dictation", ["Esc"]],
    ],
  ],
];

// external: apps/desktop/src/keys.ts answers these in the desktop window; a browser has its own
const WINDOW_KEYS: readonly Shortcut[] = [
  ["Zoom in", ["Ctrl", "+"]],
  ["Zoom out", ["Ctrl", "-"]],
  ["Normal size", ["Ctrl", "0"]],
  ["Full screen", ["F11"]],
  ["Reload", ["Ctrl", "R"]],
  ["Close", ["Ctrl", "W"]],
];
const QUIT_KEYS: Shortcut = ["Quit", ["Ctrl", "Q"]];

function Shortcuts() {
  const ofWindow = window.gatesLocal === undefined ? [] : [["Window", /\bLinux\b/.test(navigator.userAgent) ? [...WINDOW_KEYS, QUIT_KEYS] : WINDOW_KEYS] as const];
  return (
    <>
      <Head title="Shortcuts" />
      {[...SHORTCUTS, ...ofWindow].map(([group, rows]) => (
        <Grp key={group} title={group}>
          <table className="kl">
            <tbody>
              {rows.map(([what, keys]) => (
                <tr key={what}>
                  <td>{what}</td>
                  <td className="k">
                    {keys.map((x) => (
                      <kbd key={x}>{x}</kbd>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Grp>
      ))}
    </>
  );
}

export function SettingsView() {
  const section = useStore((s) => s.section);
  switch (section) {
    case "general":
      return <General />;
    case "models":
      return <ModelsPage />;
    case "instructions":
      return <Instructions />;
    case "library":
      return <Library />;
    case "tools":
      return <Tools />;
    case "packages":
      return <Packages />;
    case "images":
      return <Images />;
    case "runtime":
      return <Runtime />;
    case "advanced":
      return <Advanced />;
    case "shortcuts":
      return <Shortcuts />;
  }
}
