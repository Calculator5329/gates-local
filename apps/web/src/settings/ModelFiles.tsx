import { useState } from "react";
import { folderDialog, updateSettings } from "../lib/session/index.ts";
import { NA, useStore } from "../lib/store/store.ts";
import { Icon } from "../lib/ui/icons.tsx";
import { Status } from "../lib/ui/settings-controls.tsx";
import { Row, useAct } from "../lib/ui/settings-ui.tsx";

// why: two paths let the app run a folder's model files with llama-server, beside Ollama
export function ModelFiles() {
  const settings = useStore((s) => s.settings);
  const locked = useStore((s) => s.unavailable["settings.update"] === true);
  const set = useStore((s) => s.runtime?.modelFiles === true);
  const count = useStore((s) => (s.models ?? []).filter((m) => m.runtime === "llama-server").length);
  const current = settings === NA ? undefined : settings;
  if (current === undefined || locked) return null;
  return (
    <>
      <PathRow
        label="Model files"
        status={set ? (count > 0 ? "ok" : "warn") : undefined}
        desc={set ? `${count === 0 ? "No" : count} GGUF ${count === 1 ? "file" : "files"} found. They run with or without Ollama.` : "GGUF files in this folder show in the model picker."}
        testId="settings.runtime.model-files"
        placeholder="Folder of .gguf files"
        saved={current.modelFilesFolder}
        save={(path) => updateSettings({ modelFilesFolder: path })}
        chooseTestId="settings.runtime.model-files-choose"
      />
      <PathRow
        label="llama-server"
        desc="The program that runs them."
        testId="settings.runtime.llama-server"
        placeholder="Path to llama-server"
        saved={current.llamaServerPath}
        save={(path) => updateSettings({ llamaServerPath: path })}
      />
    </>
  );
}

function PathRow(props: { label: string; status?: "ok" | "warn" | undefined; desc: string; testId: string; placeholder: string; saved: string | undefined; save: (path: string | null) => Promise<string | null>; chooseTestId?: string }) {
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
