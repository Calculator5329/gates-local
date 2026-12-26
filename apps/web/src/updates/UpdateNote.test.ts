// The note after an unsuccessful update, on a phone: dismissing it clears the phone's own
// copy and never writes to the computer, so the button stays.
import { isValidElement, type ReactElement } from "react";
import { expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ state: undefined as unknown, dismiss: vi.fn() }));
vi.mock("../lib/store/store.ts", () => ({ NA: "na", useStore: (fn: (s: unknown) => unknown) => fn(store.state) }));
vi.mock("../lib/session/index.ts", () => ({ dismissUpdateResult: store.dismiss }));

const { UpdateNote } = await import("./UpdateNote.tsx");

type Node = ReactElement<Record<string, unknown>>;
/** Expands function components (UpdateNoteView here uses no hooks) and lists every element. */
function nodes(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  if (typeof node.type === "function") return nodes((node.type as (p: unknown) => unknown)(node.props));
  return [node, ...nodes(node.props["children"])];
}

it("a phone, where update.dismissResult is computer-only, still offers Dismiss for an unsuccessful update, and pressing it dismisses", () => {
  store.state = {
    update: { canControl: false, result: { at: 1, outcome: "stopped", line: "The update stopped. The previous version is restored." } },
    unavailable: { "update.dismissResult": true },
  };
  const dismiss = nodes(UpdateNote()).find(n => n.type === "button" && n.props["children"] === "Dismiss");
  if (dismiss === undefined) throw new Error("Expected a Dismiss button");
  expect(store.dismiss).not.toHaveBeenCalled();
  (dismiss.props["onClick"] as () => void)();
  expect(store.dismiss).toHaveBeenCalledTimes(1);
});

it("a failed update's note that sends the person to the release page has the link beside Dismiss", () => {
  const line = "The update to version 1.3.0 did not finish. Run Setup.exe or download version 1.3.0 from the release page to finish or repair it.";
  const links = (page?: string) => {
    store.state = { update: { result: { at: 1, outcome: "stopped", line, ...(page === undefined ? {} : { page }) } } };
    return nodes(UpdateNote()).filter(n => n.type === "a").map(n => [n.props["href"], n.props["children"]]);
  };
  expect(links("https://example.invalid/releases/latest")).toEqual([["https://example.invalid/releases/latest", "Release page"]]);
  expect(links()).toEqual([]);
});
