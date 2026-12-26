import { expect, it } from "vitest";
import { insertTranscript } from "./voice-audio.ts";

it("inserts speech at the cursor without removing either side of an existing draft", () => {
  expect(insertTranscript("before after", 7, "spoken words")).toEqual({ draft: "before spoken words after", cursor: 20 });
  expect(insertTranscript("existing", 0, "hello")).toEqual({ draft: "hello existing", cursor: 6 });
  expect(insertTranscript("", 0, "hello")).toEqual({ draft: "hello", cursor: 5 });
});

it("joins speech segments without changing blank lines or the existing draft", () => {
  expect(insertTranscript("", 0, " The page opens after its\n last reply.\n").draft).toBe("The page opens after its last reply.");
  expect(insertTranscript("intro\n", 6, " first\r\n \r\n next ").draft).toBe("intro\nfirst\n\nnext");
  expect(insertTranscript("", 0, " Yes!\n Alema keeps a model in memory. \n")).toEqual({ draft: "Yes! Alema keeps a model in memory.", cursor: 35 });
});
