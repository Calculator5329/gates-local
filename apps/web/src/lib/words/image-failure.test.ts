import { expect, it } from "vitest";
import { imageFailure } from "./image-failure.ts";

it.each([
  ["Not enough disk space for model.safetensors: it needs 4.2 GB more, and 1.1 GB is free. Free some space, then download it again.", "the drive is short of space: it needs 4.2 GB more, and 1.1 GB is free; free some space, then download it again"],
  ["Not enough disk space", "the drive is short of space; free some space, then download it again"],
  ["model.safetensors: the connection dropped, so the download stopped at 1 GB of 4 GB. Download it again to carry on.", "the connection dropped partway; download it again to carry on"],
  ["model.safetensors: nothing arrived for 30 s, so the download stopped at 1 GB of 4 GB. Download it again to carry on.", "the network went silent partway; download it again to carry on"],
  ["Could not reach huggingface.co for model.safetensors. Check the network, then download it again.", "Hugging Face couldn't be reached; check the network, then download it again"],
])("a picture download says what stopped it: %s", (raw, said) => {
  expect(imageFailure("download Klein", raw)).toEqual({ message: `Couldn't download Klein because ${said}.`, why: raw });
});
