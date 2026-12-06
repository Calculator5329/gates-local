import { useState } from "react";
import { updateModelSettings } from "../lib/session/index.ts";
import { Grp, Row, useAct } from "../lib/ui/settings-ui.tsx";

// why: each word becomes one argument, so a flag never passes through a shell
export const splitFlags = (text: string): string[] => text.split(/\s+/).filter((word) => word !== "");

// why: a model file starts its own llama-server, and these flags go on that start
export function StartFlags({ model, saved, locked }: { model: string; saved: readonly string[] | undefined; locked: boolean }) {
  const [value, setValue] = useState<string | null>(null);
  const [err, run] = useAct();
  const shown = value ?? (saved ?? []).join(" ");
  const save = async (text: string) => {
    const flags = splitFlags(text);
    if (await run(updateModelSettings(model, { flags: flags.length === 0 ? null : flags }))) setValue(null);
  };
  return (
    <Grp>
      <Row label="Start flags" desc="Added to llama-server when this model starts." err={err}>
        <input
          className="inp mono"
          data-testid="settings.model.start-flags"
          aria-label="Start flags"
          placeholder="--flash-attn on"
          spellCheck={false}
          disabled={locked}
          value={shown}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => { if (value !== null) void save(value); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
      </Row>
    </Grp>
  );
}
