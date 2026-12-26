import { execFileSync } from "node:child_process";
import { readLinuxListenerPid, type SyncRunner } from "@gates-local/runtime-files/ownership";

// external: netstat answers in milliseconds, where PowerShell takes one to three seconds a question
function listenerHere(port: number): number | undefined {
  if (process.platform !== "win32") return readLinuxListenerPid(port);
  const row = execFileSync("netstat.exe", ["-ano", "-p", "TCP"], { encoding: "utf8", windowsHide: true }).split("\n")
    .map((line) => line.trim().split(/\s+/)).find((columns) => columns[1] === `127.0.0.1:${port}` && columns[2] === "0.0.0.0:0");
  return row === undefined ? undefined : Number(row.at(-1));
}

// why: what PowerShell would say of this machine's processes and listeners; each call is logged
export function cimFake(calls: string[]): SyncRunner {
  return (file, args) => {
    calls.push(file);
    const listen = /-LocalPort (\d+)/.exec(args.at(-1) ?? "")?.[1];
    if (listen !== undefined) {
      const owner = listenerHere(Number(listen));
      return owner === undefined ? "" : JSON.stringify({ OwningProcess: owner });
    }
    const pid = Number(/ProcessId=(\d+)/.exec(args.at(-1) ?? "")?.[1]);
    try {
      process.kill(pid, 0);
    } catch {
      return "";
    }
    return JSON.stringify({ ProcessId: pid, CreationDate: "/Date(1)/", CommandLine: "ollama.exe serve" });
  };
}
