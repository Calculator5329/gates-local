// Links in a reply: a bare URL is a link, and a long one can wrap only at its separators.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isPageDoc, mayBePage, pageBlocks, urlsFromText } from "@gates-local/contracts";
import { createMarkdownParser, Markdown } from "./markdown.tsx";

const html = (text: string, live = false) => renderToStaticMarkup(createElement(Markdown, { text, live }));

describe("paced inline markup", () => {
  it("renders an unfinished emphasis or inline code span without flashing its delimiters", () => {
    expect(html("Start **bold", true)).toContain("<strong>bold</strong>");
    expect(html("Start **bold*", true)).toContain("<strong>bold</strong>");
    expect(html("Start *soft", true)).toContain("<em>soft</em>");
    expect(html("Use `cmd", true)).toContain("<code>cmd</code>");
    expect(html("Start **bold**", true)).toContain("<strong>bold</strong>");
    expect(html("literal **", false)).toContain("literal **");
  });
});

it("does not add a temporary blank code line just before the closing fence", () => {
  const open = html("```sh\necho hello\n", true);
  const closed = html("```sh\necho hello\n```", true);
  expect(open).toBe(closed);
});

describe("money and inline maths share the dollar sign", () => {
  it.each([
    "$5 a month, or 50$",
    "It is $5 a month, or 50$ a year.",
    "from $5/month to 50$/year, or 60$",
    "5$/month and 10$/month",
    "$1,200 now and 300$ later",
    "$5k up front, then 10k$",
    "Rent (50$) or buy ($40 off, 90$)",
    "it went from 50$-60$ to 70$",
    "$20 (was $30), now 15$",
    "$5 или 50$",
    "$5 and $10",
  ])("prices stay as typed: %s", (text) => {
    expect(html(text)).toBe(`<div class="md"><p>${text}</p></div>`);
    expect(html(`**${text}**`), "in bold").toBe(`<div class="md"><p><strong>${text}</strong></p></div>`);
    expect(html(`- ${text}`), "in a list").toBe(`<div class="md"><ul><li>${text}</li></ul></div>`);
  });

  it.each([
    ["$x$", "x"],
    ["$17 \\times 23 = 391$", "17 \\times 23 = 391"],
    ["$2x + 3y = 7$", "2x + 3y = 7"],
    ["$4ac$", "4ac"],
    ["$2(lw + lh + wh)$", "2(lw + lh + wh)"],
    ["$100$", "100"],
    ["$3.14$", "3.14"],
    ["$5 \\text{ apples and pears}$", "5 \\text{ apples and pears}"],
    ["$2^{10} = 1024$", "2^{10} = 1024"],
    ["$a = b$", "a = b"],
  ])("maths still draws: %s", (text, source) => {
    expect(html(`So ${text}.`)).toBe(`<div class="md"><p>So <code>${source}</code>.</p></div>`);
  });

  it("maths that touches a number draws, and maths after a price on the same line draws", () => {
    expect(html("10$\\times$ faster at 90$^\\circ$")).toBe('<div class="md"><p>10<code>\\times</code> faster at 90<code>^\\circ</code></p></div>');
    expect(html("the 3$x$ term")).toContain("3<code>x</code> term");
    expect(html("$5 a month, or 50$ for $x$ users")).toBe('<div class="md"><p>$5 a month, or 50$ for <code>x</code> users</p></div>');
  });
});

describe("links", () => {
  it.each(["LINKS", "# LINKS", "> LINKS", "- LINKS", "1. LINKS", "| LINKS |\n| --- |\n| LINKS |"])("keeps invented links inert through partial formatting in %s", (block) => {
    const text = block.replaceAll("LINKS", "[Invented](https://invented.example/report) **still writing");
    for (const live of [true, false]) {
      const out = renderToStaticMarkup(createElement(Markdown, { text, live, allowedLinks: new Set<string>() }));
      expect(out).toContain("Invented");
      expect(out).not.toContain("<a ");
    }
  });

  it("uses provenance when a pending destination closes", () => {
    const props = { live: true, allowedLinks: new Set<string>() };
    const text = "See [the guide](https://invented.example/report";
    expect(renderToStaticMarkup(createElement(Markdown, { ...props, text }))).toBe('<div class="md live"><p>See the guide</p></div>');
    expect(renderToStaticMarkup(createElement(Markdown, { ...props, text: text + ")" }))).not.toContain("<a ");
  });

  it.each([
    "# LINKS", "> LINKS", "- LINKS", "| Result |\n| --- |\n| LINKS |",
  ])("restricts complete URL targets in every block: %s", (block) => {
    const props = { text: block.replace("LINKS", "[Known](https://person.example/brief) [Invented](https://person.example/brief/other)"), allowedLinks: new Set(["https://person.example/brief"]) };
    const out = renderToStaticMarkup(createElement(Markdown, props));
    expect(out).toContain('href="https://person.example/brief"');
    expect(out).toContain("Invented");
    expect(out).not.toContain('href="https://person.example/brief/other"');
  });
  it.each(["https://example.com/invented.png", "images/saved.png", "javascript:alert(1)"])("shows an image label without fetching or linking %s", (url) => {
    const out = html(`![Star Trek Ship](${url})`);
    expect(out).toContain("Star Trek Ship");
    expect(out).not.toContain("!");
    expect(out).not.toContain("<a ");
    expect(out).not.toContain("<img");
  });
  it("shows only a partial link's label until the destination closes", () => {
    for (const tail of ["", "https://example.com", "https://example.com/" + "long/".repeat(80)]) {
      expect(html(`See [the guide](${tail}`, true)).toBe('<div class="md live"><p>See the guide</p></div>');
    }
    expect(html("See [the guide](https://example.com)", true)).toContain('>the guide</a>');
    expect(html("See [the guide](https://example.com", false)).toContain("[the guide](");
    expect(html("Use `[the guide](https://example.com`", true)).toContain("<code>[the guide](https://example.com</code>");
    expect(html("See [**guide**](https://example.com", true)).toContain("See **guide**</p>");
  });
  it("makes a bare https URL a link and leaves the sentence's full stop outside it", () => {
    const out = html("See https://example.com/docs.");
    expect(out).toContain('href="https://example.com/docs"');
    expect(out).toContain("</a>.");
  });

  it("offers a break after every / and - of a URL, and nowhere else", () => {
    const out = html("[https://a.example/one-two/three](https://a.example/one-two/three)");
    expect(out).toContain("https:/<wbr/>/<wbr/>a.example/<wbr/>one-<wbr/>two/<wbr/>three");
  });

  it("does not link a URL in inline code", () => {
    expect(html("`https://example.com/a`")).not.toContain("<a ");
  });

  it("keeps a label that is not a URL whole", () => {
    expect(html("[some-long label](https://example.com)")).toContain(">some-long label</a>");
  });
});

it("retains completed parses so suffix work does not grow with reply length", () => {
  const identities: boolean[] = [];
  const counts = [2, 1000].map((length) => {
    const parse = createMarkdownParser();
    const prefix = "A completed paragraph.\n\n".repeat(length);
    const initial = parse(prefix + "Tail");
    const spy = vi.spyOn(RegExp.prototype, "test");
    let latest = initial;
    try {
      for (let i = 1; i <= 20; i++) latest = parse(prefix + "Tail" + "x".repeat(i));
      identities.push(latest.blocks[0] === initial.blocks[0]);
      return spy.mock.calls.length;
    } finally { spy.mockRestore(); }
  });
  expect(counts[1]).toBeLessThanOrEqual(counts[0]! + 20);
  expect(identities).toEqual([true, true]);
});

it("keeps incremental parsing equivalent across block boundaries and resets", () => {
  const parse = createMarkdownParser();
  const text = "Heading\r\n\r\nA paragraph\r\ncontinued.\r\n\r\n## Next\n- One\n- Two\n\n```sh\necho hi\n```\n\nA | B\n-- | --\n1 | 2\n\n> Quote\n> continued\n\nEnd";
  for (let i = 1; i <= text.length; i++) {
    const prefix = text.slice(0, i);
    expect(parse(prefix).blocks).toEqual(createMarkdownParser()(prefix).blocks);
  }
  expect(parse("Reset").blocks).toEqual([{ t: "p", text: "Reset" }]);
  const lists = "1. One\n\n2. Two\n    * nested\n\n```sh\nx\n```\n\n3. Three\n$$a$$\n4. Four\n\nProse\nline two\n\n5. Five\n\\[\nb\n\\]\nEnd $c$";
  const fresh = createMarkdownParser();
  for (let i = 1; i <= lists.length; i++) {
    const prefix = lists.slice(0, i);
    expect(fresh(prefix).blocks, JSON.stringify(prefix)).toEqual(createMarkdownParser()(prefix).blocks);
  }
  expect(parse("A replacement that is longer", false).blocks).toEqual([{ t: "p", text: "A replacement that is longer" }]);
});

const DOC = "<!doctype html>\n<html><body><p>Hi</p></body></html>";
const FENCE_TEXTS = [
  `Here it is:\n\n\`\`\`html\n${DOC}\n\`\`\`\n\nDone.`,
  "A snippet:\n```html\n<p>Just a part</p>\n```",
  `Two:\n\`\`\`HTML\n${DOC}\n\`\`\`\n\`\`\`css\nbody{}\n\`\`\`\n  \`\`\`html\n${DOC}\n  \`\`\``,
  `Still writing:\n\`\`\`html\n${DOC.slice(0, 20)}`,
  "Opening:\n```html\n",
  `Windows lines:\r\n\`\`\`html\r\n${DOC.replaceAll("\n", "\r\n")}\r\n\`\`\`\r\nAfter.`,
  `Old Mac lines:\r\`\`\`html\r${DOC.replaceAll("\n", "\r")}\r\`\`\``,
  "No fences at all, only `inline` code.",
];

function rendererPages(text: string) {
  return createMarkdownParser()(text, false).blocks.flatMap((b) => {
    if (b.t !== "code" || b.lang.toLowerCase() !== "html") return [];
    return (b.closed ? isPageDoc(b.text) : mayBePage(b.text)) ? [{ code: b.text, closed: b.closed }] : [];
  });
}

it("the renderer and the page reader agree on every fence: the blocks drawn as pages are the blocks both sides call pages", () => {
  for (const text of FENCE_TEXTS) {
    const read = pageBlocks(text).map(({ code, closed }) => ({ code, closed }));
    expect(rendererPages(text), JSON.stringify(text)).toEqual(read);
  }
  expect(FENCE_TEXTS.map((t) => pageBlocks(t).length)).toEqual([1, 0, 2, 1, 1, 1, 1, 0]);
});

const rulesWith = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => (m[1] ?? "").split(",").map((s) => s.trim()).includes(selector))
  .map((m) => m[2] ?? "");

// Guards the owner's scorecard (Q17): at 360 px a table's cut fell between two columns, so the
// last column looked lost rather than a swipe away. Short columns hold one line, so the cut lands in words.
it("a table's column of short cells is marked to hold one line; a column of sentences wraps", () => {
  const out = html("| Title | Year | Publisher |\n| --- | --- | --- |\n| Effect: Schema, Services and Layers | 2026 | Northwind Technical Press |\n| Effect Schema in Practice | 2025 | Independent |");
  expect(out).toContain('<th>Title</th><th class="n s">Year</th><th class="s">Publisher</th>');
  expect(out).toContain('<td data-label="Title"><span>Effect: Schema, Services and Layers</span></td><td class="n s" data-label="Year"><span>2026</span></td><td class="s" data-label="Publisher"><span>Northwind Technical Press</span></td>');
  const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  expect(rulesWith(css, ".md td.s").join(";")).toContain("white-space:nowrap");
});

// Guards council climb-025 Q17: under about 420 px a table still cut a column at the box's edge.
// There each row stands as a card: its first cell as the title, then one line per column, named.
it("a table's cells carry their column's plain name, and under 420 px each row stacks as a card of named lines", () => {
  const out = html("| **Name** | `Size` |\n| --- | --- |\n| Qwen | 9 |");
  expect(out).toContain('<td class="s" data-label="Name"><span>Qwen</span></td><td class="n s" data-label="Size"><span>9</span></td>');
  const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8");
  const phone = css.slice(css.indexOf("@media (max-width:420px)"));
  expect(css).toContain("@media (max-width:420px)");
  expect(rulesWith(phone, ".md td[data-label]::before").join(";")).toContain("content:attr(data-label)");
  expect(rulesWith(phone, ".md tr").join(";")).toContain("display:block");
});

describe("what a reply's markdown draws", () => {
  it.each([false, true])("keeps emphasis, literal stars and exponents apart (live %s)", live => {
    const out = html("**bold with *italic* inside** ***both*** ~~old~~ __bold__ _soft_ snake_case_name 2**3 or 4**5 \\*star\\*", live);
    expect(out).toContain("<strong>bold with <em>italic</em> inside</strong> <strong><em>both</em></strong>");
    expect(out).toContain("<del>old</del> <strong>bold</strong> <em>soft</em> snake_case_name 2**3 or 4**5 *star*");
    expect(html("`\\*word\\* ~~x~~`", live)).toContain("<code>\\*word\\* ~~x~~</code>");
  });
  it("draws breaks, subscripts and common entities without interpreting arbitrary HTML", () => {
    const out = html("A<br>B H<sub>2</sub>O &amp; x<sup>2</sup> &lt;img&gt; <img src=x> <sub onclick='f()'>bad</sub>");
    expect(out).toContain("A<br/>B H<sub>2</sub>O &amp; x<sup>2</sup> &lt;img&gt; &lt;img src=x&gt;");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<sub onclick");
  });

  it("renders rules between paragraphs and the last two heading levels", () => {
    expect(html("First\n---\n##### Fifth\n* * *\n###### Sixth")).toContain("<p>First</p><hr/><h5>Fifth</h5><hr/><h6>Sixth</h6>");
    expect(html("1. Keep\n2. This\n\n* * *")).toContain("</ol><hr/>");
  });
  it("quotes keep their lists, code and inner quotes, without turning examples into pages", () => {
    const out = html("> Steps\n>\n> - one\n> - two\n>\n> ```html\n> <p>literal</p>\n> ```\n> > Note");
    expect(out).toContain("<blockquote><p>Steps</p><ul><li>one</li><li>two</li></ul>");
    expect(out).toContain("&lt;p&gt;literal&lt;/p&gt;");
    expect(out).toContain("<blockquote>Note</blockquote>");
    expect(out).not.toContain("<iframe");
  });
  it("draws open and finished tasks as read-only checkboxes", () => {
    const out = html("- [ ] order parts\n- [x] turn off power");
    expect(out.match(/type="checkbox"/g)).toHaveLength(2);
    expect(out.match(/disabled=""/g)).toHaveLength(2);
    expect(out.match(/checked=""/g)).toHaveLength(1);
    expect(out).not.toContain("[ ]");
  });

  it("workspace links and relative files show their label, with file names left alone in code", () => {
    for (const dest of ["file:///workspace/report.md", "/workspace/report.md", "sandbox:/workspace/report.md", "report.md"]) {
      expect(html(`I saved [the report](${dest}).`)).toContain("<p>I saved the report.</p>");
    }
    expect(html("See file:///workspace/data/total.csv.")).toContain("<p>See data/total.csv.</p>");
    expect(html("`file:///workspace/data/total.csv`")).toContain("<code>file:///workspace/data/total.csv</code>");
  });

  it("web links keep brackets in the address and titles out of it, and a mail address stays text", () => {
    const url = "https://example.com/Mercury_(planet)";
    const text = `[planet](${url} "Mercury")`;
    expect(html(text)).toContain(`href="${url}"`);
    expect(html("[contact](mailto:hello@example.org)")).toContain("<p>contact (hello@example.org)</p>");
    expect(html("[wrong](javascript:alert(1))")).not.toContain("<a ");
    const linked = (source: string) => renderToStaticMarkup(createElement(Markdown, { text, allowedLinks: new Set(urlsFromText(source)) }));
    expect(linked(text)).toContain(`href="${url}"`);
    expect(linked("https://example.com/Mercury_")).not.toContain("<a ");
  });

  it("a long fence keeps the shorter example inside, and tilde fences are code too", () => {
    const code = "```js\nhello\n```";
    const out = html("````markdown\n" + code + "\n````\n~~~python\nprint(1)\n~~~");
    expect(out.match(/<pre/g)).toHaveLength(2);
    expect(out).toContain(code);
    expect(out).toContain('class="cb-lang">python</span>');
    expect(pageBlocks("````md\n```html\n" + DOC + "\n```\n````")).toEqual([]);
    for (const fence of ["~~~~", "````"]) {
      const block = fence + "html\n" + DOC + "\n" + fence;
      expect(pageBlocks(block)).toEqual([{ start: 0, end: block.length, code: DOC, closed: true }]);
      expect(rendererPages(block)).toEqual([{ code: DOC, closed: true }]);
    }
  });

  it("table columns keep escaped pipes and pipes in code, with short alignment rules", () => {
    const out = html("| Name | Amount | Note |\n|:-|-:|:-:|\n| A \\| B | $12.50 | `a|b` code |");
    expect(out).toContain("<span>A | B</span>");
    expect(out).toContain("<span><code>a|b</code> code</span>");
    expect(out).toMatch(/data-align="right"[^>]*><span>\$12.50<\/span>/);
    expect(out).toContain('data-align="center"');
    expect(html("A | B\n-|-\nx | y")).toContain("<table>");
    expect(html("a | b\n---\nend")).toContain("a | b");
  });

  it("text that looks like HTML shows as text in prose, a heading or a quote, and quotes and numbered lists draw as themselves", () => {
    const prose = html("Say <script>alert(1)</script> and <b>loud</b>");
    expect(prose).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(prose).toContain("&lt;b&gt;loud&lt;/b&gt;");
    expect(prose).not.toContain("<script");
    expect(prose).not.toContain("<b>");
    const heading = html("# Title <img src=x onerror=alert(1)>");
    expect(heading).toContain("<h1>Title &lt;img src=x onerror=alert(1)&gt;</h1>");
    const quote = html("> Quoted <iframe src=https://x.example></iframe>");
    expect(quote).toContain("<blockquote>Quoted &lt;iframe");
    expect(quote).not.toContain("<iframe");
    expect(html("1. one\n2. two")).toContain("<ol><li>one</li><li>two</li></ol>");
  });

  it("a long URL with no / or - still offers a break every 32 characters", () => {
    const run = "a".repeat(70);
    const out = html(`See https://example.com/${run}`);
    expect(out).toContain(`example.com/<wbr/>${"a".repeat(32)}<wbr/>${"a".repeat(32)}<wbr/>${"a".repeat(6)}</a>`);
  });

  it("a closed *word* is italic with its asterisks gone, live or saved", () => {
    for (const live of [false, true]) {
      const out = html("A *soft* word", live);
      expect(out).toContain("<em>soft</em>");
      expect(out).not.toContain("*");
    }
  });

  it("a code block names its language at the top left and its copy button sits at the top right, shown on hover or keyboard focus", () => {
    const css = readFileSync(new URL("../app/styles.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const out = html("```sh\necho hi\n```");
    // council climb-025 Q17: Wrap sits before Copy, shown only at 480 px and below (mobile.spec.ts)
    expect(out).toMatch(/<div class="cb-h"><span class="cb-lang">sh<\/span><button[^>]*class="cb-wrap"[^>]*aria-pressed="false"[^>]*>.*?<\/button><button[^>]*class="cb-copy"/);
    expect(rulesWith(css, ".cb-wrap").some((body) => body.includes("display:none"))).toBe(true);
    expect(rulesWith(css, ".md .cb-h").some((body) => body.includes("display:flex"))).toBe(true);
    const reply = readFileSync(new URL("./markdown.css", import.meta.url), "utf8");
    expect(rulesWith(reply, ".md .cb-h").some(body => body.includes("position:sticky") && body.includes("top:20px"))).toBe(true);
    expect(rulesWith(css, ".cb-copy").some((body) => body.includes("margin-left:auto") && body.includes("opacity:0"))).toBe(true);
    expect(rulesWith(css, ".md .cb:hover .cb-copy").some((body) => body.includes("opacity:1"))).toBe(true);
    expect(rulesWith(css, ".md .cb:focus-within .cb-copy").some((body) => body.includes("opacity:1"))).toBe(true);
  });

  // QA 2026-12-06: models write loose lists, so every step read "1."
  it("a numbered list stays one list across blank lines, a code block or a maths block between its steps, and a list split by prose keeps counting", () => {
    expect(html("1. Find the total\n\n2. Subtract\n\n3. Answer")).toContain("<ol><li>Find the total</li><li>Subtract</li><li>Answer</li></ol>");
    const fenced = html("1. Install the timer\n\n```sh\nsystemctl enable x\n```\n\n2. Check it ran");
    expect(fenced.match(/<ol/g)).toHaveLength(1);
    expect(fenced).toMatch(/<ol><li>Install the timer<div class="cb">[\s\S]*systemctl enable x[\s\S]*<\/li><li>Check it ran<\/li><\/ol>/);
    const maths = html("1. Area\n$$A = \\pi r^2$$\n2. Volume");
    expect(maths.match(/<ol/g)).toHaveLength(1);
    expect(maths).toContain("<li>Volume</li>");
    const split = html("1. One\n2. Two\n\nA note between them.\n\n3. Three");
    expect(split).toContain('<ol start="3"><li>Three</li></ol>');
  });

  it("an indented bullet under a numbered step nests inside that step instead of becoming the next number", () => {
    const out = html("1. Prepare the soil\n    * Choose a spot\n2. Select plants\n    * Pick hardy ones");
    expect(out).toBe('<div class="md"><ol><li>Prepare the soil<ul><li>Choose a spot</li></ul></li><li>Select plants<ul><li>Pick hardy ones</li></ul></li></ol></div>');
  });

  it("$$ and \\[ maths stand apart as their own block, even right under a line of prose; inline $ and \\( maths draw as code, and prices stay text", () => {
    const block = html("The quadratic formula is:\n$$x = \\frac{-b}{2a}$$\nDone.");
    expect(block).toContain('<p>The quadratic formula is:</p><div class="math" data-testid="chat.markdown.math"><code>x = \\frac{-b}{2a}</code></div><p>Done.</p>');
    expect(html("\\[\nE = mc^2\n\\]")).toContain('<div class="math" data-testid="chat.markdown.math"><code>E = mc^2</code></div>');
    expect(html("Inline $17 \\times 23 = 391$ and \\(a+b\\).")).toContain("Inline <code>17 \\times 23 = 391</code> and <code>a+b</code>.");
    expect(html("It costs $5 and $10 today.")).toContain("<p>It costs $5 and $10 today.</p>");
    expect(html("**Lemma 1.** *If $p \\mid ab$ then $p \\mid a$.*"), "maths inside bold and italic too").toContain(
      "<strong>Lemma 1.</strong> <em>If <code>p \\mid ab</code> then <code>p \\mid a</code>.</em>",
    );
    expect(html("**Step 1: call `square(n)`**"), "and code inside bold").toContain("<strong>Step 1: call <code>square(n)</code></strong>");
    const thought = renderToStaticMarkup(createElement(Markdown, { text: "So the area is\n$$A = \\pi r^2$$\nthen double it.", thought: true }));
    expect(thought, "a thought sets maths apart the same way").toContain('<div class="math" data-testid="chat.markdown.math"><code>A = \\pi r^2</code></div>');
    expect(html("Broken:\n$$\\frac{1}{", false), "an unclosed block in a finished reply stays its own text").toContain("<p>Broken:\n$$\\frac{1}{</p>");
  });

  it("a single typed line break stays a line break", () => {
    expect(html("1\n2\n3")).toContain("<p>1\n2\n3</p>");
    const css = readFileSync(new URL("./markdown.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rulesWith(css, ".md p").join(";")).toContain("white-space:pre-line");
  });

  // council climb-025 Q17: at 360 px an unwrapped command was cut mid-token with no cue
  it.each([[360, true], [412, true], [430, false], [1280, false]])("at %i px a code block starts wrapped: %s, and its Wrap toggle says so", (width, wrapped) => {
    vi.stubGlobal("matchMedia", (q: string) => {
      const max = /max-width:\s*(\d+)px/.exec(q)?.[1];
      return { matches: max !== undefined && width <= Number(max) };
    });
    try {
      const out = html("```sh\nsqlite3 -readonly -header -column library.db\n```");
      expect(out).toMatch(new RegExp(`class="cb-wrap"[^>]*aria-pressed="${wrapped}"`));
      expect(out.includes('<pre class="wrap">'), "the block's class").toBe(wrapped);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
