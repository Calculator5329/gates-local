// Layout adapts T3 Code (MIT, Copyright (c) 2026 T3 Tools Inc.); full notice in LICENSES/T3-Code-MIT.txt.
// The banner docked above the composer, one per runtime state; its words are words.tsx.
import type { ReactNode } from "react";
import { describeModel, gb } from "../lib/words/format.ts";
import { Icon } from "../lib/ui/icons.tsx";
import { modelNameKey } from "../models/pick.ts";
import { downloadFirst } from "./first-download.ts";
import { firstModelOffer } from "./first-offer.ts";
import { firstPull, openSettings, recheckRuntime } from "../lib/session/index.ts";
import { NA, type State, useStore, waitingReplies } from "../lib/store/store.ts";
import { booting, canUseOwn, FAIL_FALLBACK, failWhy, failWords, INSTALL_TITLE, type InstallSize, installStep, Looked, ollamaQuiet, OWN_STOPPED, OWN_STOPPED_BODY, ownCopyNote, portOf, PORT_TAKEN, PORT_TAKEN_BODY, reloadWindow, rtOf, searching, STALLED, STILL_CONNECTING, underTitle, unread, useInstallStall, useStillConnecting } from "./words.tsx";

function Shell({ icon, role, title, children }: { icon: ReactNode; role: "status" | "alert"; title: string; children: ReactNode }) {
  return (
    <div className="banner" role={role}>
      {icon}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="bt">{title}</div>
        {children}
      </div>
    </div>
  );
}

function UseOwnButton() {
  const can = useStore(canUseOwn);
  return can ? <button type="button" className="btn primary" data-testid="chat.banner.use-own" onClick={() => openSettings("runtime", false, true)}>Use Gates Local's Ollama</button> : null;
}

const RetryButton = ({ primary }: { primary?: boolean }) => (
  <button type="button" className={primary ? "btn primary" : "btn outline"} data-testid="chat.banner.retry" onClick={() => void recheckRuntime()}>
    Retry
  </button>
);

const waitsHere = (s: State): boolean => s.threadId !== null && waitingReplies(s).some((q) => q.threadId === s.threadId && q.draw === undefined);

function FirstModel() {
  const entry = useStore(firstModelOffer);
  const downloading = useStore((s) => firstPull(s) !== undefined);
  const catalog = useStore((s) => (s.catalog === NA ? undefined : s.catalog));
  const waits = useStore(waitsHere);
  const failed = useStore((s) => entry === undefined ? undefined : Object.values(s.pulls).find((p) => p.state === "error" && modelNameKey(p.name.trim()) === modelNameKey(entry.name)));
  if (entry === undefined || downloading) return null;
  const name = describeModel(entry.name, catalog).name;
  return (
    <Shell icon={<Icon id="download" />} role="status" title={waits ? "Your message waits for a model" : "Download your first model"}>
      <div className="bm">
        {failed ? [`${name} did not finish downloading.`, failed.message].filter(Boolean).join(" ") : name}
        <span className="fig"> · {gb(entry.downloadBytes)} download</span>
      </div>
      <div className="ba">
        <button type="button" className="btn primary" data-testid="chat.banner.first-model" onClick={() => downloadFirst(entry.name)}>
          Download and start
        </button>
      </div>
    </Shell>
  );
}

function Installing({ install }: { install: InstallSize | undefined }) {
  const { stalled, words, retry } = useInstallStall(install);
  return (
    <Shell icon={stalled ? <Icon id="alert" cls="warn" /> : <Icon id="download" />} role="status" title={INSTALL_TITLE}>
      <div className="bm">
        {stalled ? STALLED : installStep(install)}
        {words === undefined ? null : <span className="fig"> · {words}</span>}
      </div>
      {stalled ? (
        <div className="ba">
          <button type="button" className="btn primary" data-testid="chat.banner.retry-install" onClick={retry}>
            Retry
          </button>
        </div>
      ) : null}
    </Shell>
  );
}

export function Banner() {
  const rt = useStore(rtOf);
  const baseUrl = useStore((s) => s.runtime?.baseUrl);
  const detail = useStore((s) => s.runtime?.detail);
  const own = useStore(ownCopyNote);
  const install = useStore((s) => s.runtime?.install);
  const failure = useStore((s) => s.runtime?.failure);
  const firstRun = useStore((s) => s.view === "firstrun");
  const boot = useStore(booting);
  const none = useStore(unread);
  const looking = useStore(searching);
  const quiet = useStore(ollamaQuiet);
  const canOwn = useStore(canUseOwn);
  const port = portOf(baseUrl);
  const stuck = useStillConnecting(none && !boot && !firstRun);
  if (firstRun || boot) return null;
  if (none) {
    return stuck === undefined ? null : (
      <Shell icon={<Icon id="spin" cls="spin warn" />} role="status" title={STILL_CONNECTING}>
        <div className="bm">{stuck}</div>
        <div className="ba">
          <button type="button" className="btn outline" data-testid="chat.banner.reload" onClick={reloadWindow}>
            Reload window
          </button>
        </div>
      </Shell>
    );
  }
  // why: installing stays, since the owner asked for it; offline is the app's own server
  if (quiet && rt !== "installing" && rt !== "offline") return null;
  switch (rt) {
    case "ready":
      return <FirstModel />;
    case "installing":
      return <Installing install={install} />;
    case "wrong":
      return (
        <Shell icon={<Icon id="alert" cls="err" />} role="alert" title={PORT_TAKEN}>
          <div className="bm" data-why={`Another program answers on localhost:${port}.`}>
            {PORT_TAKEN_BODY}
          </div>
          <div className="ba">
            <UseOwnButton />
            <RetryButton />
          </div>
        </Shell>
      );
    case "starting":
      return looking ? (
        <Shell icon={<Icon id="spin" cls="spin warn" />} role="status" title="Looking for Ollama">
          <div className="bm">
            Checking <span className="mono">localhost:{port}</span><Looked />
          </div>
        </Shell>
      ) : (
        <Shell icon={<Icon id="spin" cls="spin warn" />} role="status" title="Starting Ollama">
          <div className="bm">
            Waiting for <span className="mono">localhost:{port}</span>. The first start after boot takes a few seconds.
          </div>
        </Shell>
      );
    case "missing":
      return (
        <Shell icon={<Icon id="alert" cls="warn" />} role="alert" title="Ollama isn't installed">
          <div className="bm">
            {own === "" ? "" : `${own} `}Install Ollama from ollama.com, then retry.
          </div>
          <div className="ba">
            <UseOwnButton />
            <RetryButton primary={!canOwn} />
          </div>
        </Shell>
      );
    case "stopped":
      return (
        <Shell icon={<Icon id="alert" cls="warn" />} role="alert" title={own === "" ? "Ollama isn't running" : OWN_STOPPED}>
          {own === "" ? (
            <div className="bm">
              Nothing answers on <span className="mono">localhost:{port}</span>. Start Ollama, then retry.
            </div>
          ) : (
            <div className="bm">{OWN_STOPPED_BODY}</div>
          )}
          <div className="ba">
            <RetryButton primary />
          </div>
        </Shell>
      );
    case "error":
      return (
        <Shell icon={<Icon id="alert" cls="err" />} role="alert" title={failWords(failure).title}>
          <div className="bm" data-why={failWhy(detail, failure)}>{underTitle(detail, failure) ?? FAIL_FALLBACK[failure ?? "start"]}</div>
          <div className="ba">
            <RetryButton primary />
          </div>
        </Shell>
      );
    case "offline":
      return (
        <Shell icon={<Icon id="spin" cls="spin warn" />} role="status" title="Reconnecting to Gates Local">
          <div className="bm">The app's server stopped answering. Your threads are saved; chat picks up when it's back.</div>
        </Shell>
      );
  }
}
