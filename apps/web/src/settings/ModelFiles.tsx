import { useEffect, useState } from "react";
import type { SettingsPatch } from "@gates-local/contracts";
import { folderDialog, refreshModels, updateSettings } from "../lib/session/index.ts";
import { NA, type State, getState, useStore } from "../lib/store/store.ts";
import { Icon } from "../lib/ui/icons.tsx";
import { useDocumentEvent } from "../lib/ui/kit/events.ts";
import { Status } from "../lib/ui/settings-controls.tsx";
import { Row, useAct } from "../lib/ui/settings-ui.tsx";

const filesLine = (count: number) => (count === 0 ? "No GGUF files found." : `${count} GGUF ${count === 1 ? "file" : "files"} found. They run with or without Ollama.`);

// why: two paths let the app run a folder's model files with llama-server, beside Ollama
export function ModelFiles() {
  const settings = useStore((s) => s.settings);
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const set = useStore((s) => s.runtime?.modelFiles === true);
  const models = useStore((s) => s.models);
  const count = (models ?? []).filter((m) => m.runtime === "llama-server").length;
  // why: the list the window held when a path was saved; the count is said once a later read lands
  const [saved, setSaved] = useState<{ readonly models: State["models"] }>();
  if (saved !== undefined && models !== saved.models) setSaved(undefined);
  const current = settings === NA ? undefined : settings;
  // why: with no folder there is nothing new to find, and each read also replaces the runtime state
  const folder = current?.modelFilesFolder;
  // oxlint-disable-next-line gates/effect-needs-reason -- files can be added to the folder while the app runs, so opening this row reads the models again
  useEffect(() => { if (folder !== undefined) void refreshModels(); }, [folder]);
  useDocumentEvent("focus", () => { if (folder !== undefined) void refreshModels(); }, { on: "window" });
  if (current === undefined || locked) return null;
  const save = async (patch: SettingsPatch): Promise<string | null> => {
    const mark = { models: getState().models };
    setSaved(mark);
    const err = await updateSettings(patch);
    if (err === null) await refreshModels();
    setSaved((now) => (now === mark ? undefined : now));
    return err;
  };
  const looking = models === undefined || saved !== undefined;
  return (
    <>
      <PathRow
        label="Model files"
        status={set ? (looking ? "run" : count > 0 ? "ok" : "warn") : undefined}
        desc={set ? (looking ? "Looking for GGUF files…" : filesLine(count)) : "GGUF files in this folder show in the model picker."}
        testId="settings.runtime.model-files"
        placeholder="Folder of .gguf files"
        saved={current.modelFilesFolder}
        save={(path) => save({ modelFilesFolder: path })}
        chooseTestId="settings.runtime.model-files-choose"
      />
      <PathRow
        label="llama-server"
        desc="The program that runs them."
        testId="settings.runtime.llama-server"
        placeholder="Path to llama-server"
        saved={current.llamaServerPath}
        save={(path) => save({ llamaServerPath: path })}
      />
    </>
  );
}

function PathRow(props: { label: string; status?: "ok" | "warn" | "run" | undefined; desc: string; testId: string; placeholder: string; saved: string | undefined; save: (path: string | null) => Promise<string | null>; chooseTestId?: string }) {
  const [value, setValue] = useState<string | null>(null);
  const [err, run] = useAct();
  const dialog = props.chooseTestId === undefined ? undefined : folderDialog();
  const save = async (path: string | null) => { if (await run(props.save(path))) setValue(null); };
  return (
    <Row label={props.status === undefined ? props.label : <Status dot={props.status}>{props.label}</Status>} desc={props.desc} err={err}>
      <input
        className="inp mono"
        data-testid={props.testId}
        aria-label={props.label}
        placeholder={props.placeholder}
        spellCheck={false}
        value={value ?? props.saved ?? ""}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => { if (value !== null) void save(value.trim() === "" ? null : value.trim()); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
      {dialog === undefined ? null : (
        <button type="button" className="btn outline" data-testid={props.chooseTestId} aria-label={`Choose the ${props.label.toLowerCase()} folder`} data-tip="Choose folder" onClick={() => void dialog(props.saved).then((picked) => picked === null ? undefined : save(picked)).catch(() => undefined)}>
          <Icon id="folder" />
        </button>
      )}
    </Row>
  );
}
