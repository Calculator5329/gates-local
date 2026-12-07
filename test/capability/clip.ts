// A run's recording made into the clip the board plays: the dead time before the person starts
// is trimmed off, and a small seconds counter is burned into the bottom right corner. It counts
// from Send and stops where the job is done. Nothing inside the job is cut or sped up.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

/** Seconds since the recording began. */
export interface ClipTimes {
  /** Where the clip starts: just before the person does anything. */
  from: number;
  send: number;
  /** Where the job was done; the end of the recording when it never was. */
  done: number | undefined;
}

const seconds = (file: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim());

/** Writes `clip.mp4` beside `webm` (h264, plays anywhere) and returns both lengths in seconds. */
export function makeClip(webm: string, times: ClipTimes): { mp4: string; mp4Seconds: number; webmSeconds: number } {
  const dir = path.dirname(webm);
  const webmSeconds = seconds(webm);
  const from = Math.max(0, Math.min(times.from, times.send));
  const send = (times.send - from).toFixed(2);
  const ran = (Math.max(0, (times.done ?? webmSeconds) - times.send)).toFixed(2);
  // drawtext reads the text from a file so its own escaping is the only one in play:
  // whole seconds, a point, tenths, held at zero before Send and at the last value after done.
  const at = `clip(t-${send},0,${ran})`;
  writeFileSync(path.join(dir, "counter.txt"), `%{eif:floor(${at}):d}.%{eif:mod(floor(${at}*10),10):d} s`);
  const counter = "drawtext=textfile=counter.txt:font=monospace:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.72:boxborderw=8:x=w-tw-16:y=h-th-14";
  const mp4 = path.join(dir, "clip.mp4");
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-ss", from.toFixed(2), "-i", path.basename(webm), "-vf", counter,
    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-fps_mode", "vfr", "-movflags", "+faststart", "-an", "clip.mp4",
  ], { cwd: dir });
  return { mp4, mp4Seconds: seconds(mp4), webmSeconds };
}
