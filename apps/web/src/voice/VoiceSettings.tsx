import { useRef, useState } from "react";
import { call, updateSettings } from "../lib/session/index.ts";
import { getState, NA, setState, useStore } from "../lib/store/store.ts";
import { COMPUTER_ONLY, Grp, Row, Skel } from "../lib/ui/settings-ui.tsx";
import { setTalk, useTalk } from "./talk.ts";


function begin() {
  setState((s) => ({ voiceConnectionVersion: s.voiceConnectionVersion + 1 }));
  return getState().voiceConnectionVersion;
}

export function VoiceSettings() {
  const settings = useStore((s) => s.settings);
  const savedVersion = useStore((s) => s.voiceConnectionVersion);
  const [url, setUrl] = useState<string | null>(null);
  const [pendingVersion, setBusy] = useState<number | null>(null);
  const busy = pendingVersion === savedVersion;
  const [err, fail] = useState<string | null>(null);
  const attempt = useRef(0);
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const talk = useTalk().on;
  // why: a connect still on its way when the field goes must not save or write into a gone card
  const [endsAttempt] = useState(() => (el: HTMLInputElement | null) => (el === null ? undefined : () => { attempt.current++; setBusy(null); }));
  if (settings === NA) return null;
  // why: settings normally arrive before Settings can open; if not, the card keeps its shape.
  if (settings === undefined) return <Grp title="Voice to text" busy>
    <Row label="Speech server" desc={<Skel w="22em" />}><Skel w="18em" /></Row>
  </Grp>;
  const address = url ?? settings.whisperUrl ?? "http://127.0.0.1:8178";
  // why: connected to the address in the field, Connect would do nothing new
  const same = settings.whisperUrl !== undefined && address.trim() === settings.whisperUrl;
  const connect = async () => {
    const current = ++attempt.current;
    const version = begin();
    const valid = () => attempt.current === current && getState().voiceConnectionVersion === version;
    setBusy(version); fail(null);
    try {
      const target = address.trim();
      await call("voice.check", { url: target });
      if (!valid()) return;
      const error = await updateSettings({ whisperUrl: target }, { voiceActionStarted: true });
      if (valid()) fail(error);
    } catch (e) { if (valid()) fail(e instanceof Error ? e.message : "Could not connect to whisper.cpp."); }
    finally { if (valid()) setBusy(null); }
  };
  const disconnect = async () => {
    const current = ++attempt.current;
    const version = begin();
    setBusy(null); fail(null);
    const error = await updateSettings({ whisperUrl: null }, { voiceActionStarted: true });
    if (attempt.current === current && getState().voiceConnectionVersion === version) fail(error);
  };
  return <Grp title="Voice to text">
    <Row label="Speech server" desc={settings.whisperUrl ? "Connected" : locked ? `Off. ${COMPUTER_ONLY}` : undefined} err={err}>
      {locked ? null : <>
        <input ref={endsAttempt} className="inp" data-testid="settings.voice.address" aria-label="whisper.cpp address" value={address} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
        {same && !busy ? null : <button type="button" className="btn outline" data-testid="settings.voice.connect" disabled={busy} onClick={() => void connect()}>{busy ? "Connecting…" : "Connect"}</button>}
        {settings.whisperUrl ? <button type="button" className="btn ghost" data-testid="settings.voice.disconnect" onClick={() => void disconnect()}>Disconnect</button> : null}
      </>}
    </Row>
    {settings.whisperUrl ? <Row label="Talk mode" desc="Try-out, on this device. Hold the microphone or Space to talk; let go to send.">
      <button type="button" className="switch" role="switch" data-testid="settings.voice.talk" aria-checked={talk} aria-label="Talk mode" onClick={() => setTalk({ on: !talk })} />
    </Row> : null}
  </Grp>;
}
