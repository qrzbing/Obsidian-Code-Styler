import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CodeStyler } from "../src/quartz/index";

function makeTempVault() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "code-styler-quartz-"));
	fs.mkdirSync(path.join(dir, "code"), { recursive: true });
	fs.mkdirSync(path.join(dir, "notes"), { recursive: true });
	fs.mkdirSync(path.join(dir, "models", "lumine"), { recursive: true });
	fs.writeFileSync(
		path.join(dir, "models", "lumine", "config.json"),
		JSON.stringify({ a: 1, b: 2, c: 3, d: 4, e: 5 }, null, 2) + "\n",
	);
	fs.writeFileSync(
		path.join(dir, "code", "example.py"),
		[
			"def alpha():",
			"    return 1  # foo",
			"def beta():",
			"    return 2  # bar42",
			"def gamma():",
			"    return 3",
			"def delta():",
			"    return 4",
		].join("\n") + "\n",
	);
	fs.writeFileSync(
		path.join(dir, "code", "script"),
		"#!/bin/sh\necho hello\n",
	);
	fs.writeFileSync(
		path.join(dir, "code", "demo.service"),
		"[Unit]\nDescription=Demo\n",
	);
	fs.writeFileSync(
		path.join(dir, "notes", "sibling.txt"),
		"sibling line 1\nsibling line 2\n",
	);
	return dir;
}

/**
 * Simulates the Quartz 5 pipeline:
 * 1. CodeStyler markdownPlugin (MDAST)
 * 2. remark-rehype + @quartz-community/syntax-highlighting (produces <figure><pre><code><span data-line>...))
 * 3. CodeStyler htmlPlugin (HAST)
 */
function runQuartzPipeline(mdastNode, { directory, relativePath = "notes/test.md", frontmatter, options, simulateShiki = true, fileValue }) {
	const plugin = CodeStyler(options);
	const ctx = { argv: { directory } };
	const file = {
		path: path.join(directory, relativePath),
		value: fileValue,
		data: {
			filePath: path.join(directory, relativePath),
			relativePath,
			frontmatter,
		},
	};
	const mdTree = { type: "root", children: Array.isArray(mdastNode) ? mdastNode : [mdastNode] };
	const remarkPlugins = plugin.markdownPlugins(ctx);
	for (const remarkPlugin of remarkPlugins) {
		remarkPlugin()(mdTree, file);
	}

	// Convert MDAST -> HAST (and optionally simulate rehype-pretty-code / Shiki output)
	const hastChildren = mdTree.children.map(node => {
		if (node.type === "codeStylerError") {
			return {
				type: "element",
				tagName: node.data.hName,
				properties: { ...node.data.hProperties },
				children: [{
					type: "element",
					tagName: "p",
					properties: {},
					children: node.children[0].children.map(c =>
						c.type === "strong"
							? { type: "element", tagName: "strong", properties: {}, children: [{ type: "text", value: c.children[0].value }] }
							: { type: "text", value: c.value },
					),
				}],
			};
		}
		if (node.type === "codeStylerReference") {
			const codeNode = node.children[0];
			const codeText = codeNode.value ?? "";
			const inner = simulateShiki
				? {
					type: "element",
					tagName: "figure",
					properties: { "data-rehype-pretty-code-figure": "" },
					children: [{
						type: "element",
						tagName: "pre",
						properties: { "data-language": codeNode.lang },
						children: [{
							type: "element",
							tagName: "code",
							properties: { "data-language": codeNode.lang, "data-theme": "github-light github-dark" },
							children: codeText.split("\n").flatMap((line, i, arr) => {
								const span = {
									type: "element",
									tagName: "span",
									properties: { "data-line": "" },
									children: [{ type: "element", tagName: "span", properties: { style: "color:var(--shiki-light)" }, children: [{ type: "text", value: line || " " }] }],
								};
								return i < arr.length - 1 ? [span, { type: "text", value: "\n" }] : [span];
							}),
						}],
					}],
				}
				: {
					type: "element",
					tagName: "pre",
					properties: {},
					children: [{
						type: "element",
						tagName: "code",
						properties: { className: [`language-${codeNode.lang}`] },
						children: [{ type: "text", value: codeText + "\n" }],
					}],
				};

			return {
				type: "element",
				tagName: node.data.hName,
				properties: { ...node.data.hProperties },
				children: [inner],
			};
		}
		if (node.type === "paragraph") {
			return {
				type: "element",
				tagName: "p",
				properties: {},
				children: (node.children ?? []).map(c =>
					c.type === "text"
						? { type: "text", value: c.value ?? "" }
						: { type: "element", tagName: c.type === "inlineCode" ? "code" : "span", properties: {}, children: [{ type: "text", value: c.value ?? textOf(c) }] },
				),
			};
		}
		return {
			type: "element",
			tagName: "pre",
			properties: {},
			children: [{ type: "element", tagName: "code", properties: {}, children: [{ type: "text", value: node.value ?? "" }] }],
		};
	});

	const hastTree = { type: "root", children: hastChildren };
	const rehypePlugins = plugin.htmlPlugins(ctx);
	for (const rehypePlugin of rehypePlugins) {
		rehypePlugin()(hastTree, file);
	}

	return { mdTree, hastTree, file, plugin };
}

function getLineSpans(figure) {
	const container = figure.children[0].tagName === "details" ? figure.children[0] : figure;
	const pre = container.children.find(c => c.type === "element" && c.tagName === "pre");
	const code = pre.children.find(c => c.type === "element" && c.tagName === "code");
	const lines = code.children.filter(c => c.type === "element" && c.tagName === "span" && "data-line" in c.properties);
	return { pre, code, lines, container };
}

function textOf(node) {
	if (node.type === "text") return node.value;
	if (Array.isArray(node.children)) return node.children.map(textOf).join("");
	return "";
}

describe("Quartz 5 CodeStyler reference plugin", () => {
	let vaultDir;

	beforeEach(() => {
		vaultDir = makeTempVault();
	});

	afterEach(() => {
		fs.rmSync(vaultDir, { recursive: true, force: true });
	});

	it("renders multi-range lines with original line numbers, ellipses, highlights, and clipboard text", () => {
		const { hastTree } = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: "title=\"Example Py\" {2,6}",
				value: "file: \"@/code/example.py\"\nlines: \"1-2,4,6-7\"",
			},
			{ directory: vaultDir },
		);

		const figure = hastTree.children[0];
		expect(figure.tagName).toBe("figure");
		expect(figure.properties["data-code-styler-reference"]).toBe("");

		const { code, lines, container } = getLineSpans(figure);
		expect(container.tagName).toBe("details");
		expect(container.properties.open).toBe(true);

		const summary = container.children[0];
		expect(summary.tagName).toBe("summary");
		expect(textOf(summary)).toContain("Python");
		expect(textOf(summary)).toContain("Example Py");

		expect(lines.map(l => l.properties["data-line-number"] ?? "...")).toEqual([
			"1", "2", "...", "4", "...", "6", "7",
		]);
		expect(lines[1].properties["data-highlighted-line"]).toBe("");
		expect(lines[5].properties["data-highlighted-line"]).toBe("");
		expect(lines[0].properties["data-highlighted-line"]).toBeUndefined();
		expect(lines[2].properties["data-code-styler-ellipsis"]).toBe("");
		expect(textOf(lines[2])).toBe("...");

		expect(JSON.parse(code.properties["data-clipboard"])).toBe(
			"def alpha():\n    return 1  # foo\n...\n    return 2  # bar42\n...\n    return 3\ndef delta():",
		);
	});

	it("supports leading, trailing, consecutive commas and comma-only lines", () => {
		const { hastTree } = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: null,
				value: "file: \"@/code/example.py\"\nlines: \",1,,3,\"",
			},
			{ directory: vaultDir },
		);
		const { lines } = getLineSpans(hastTree.children[0]);
		expect(lines.map(l => l.properties["data-line-number"] ?? "...")).toEqual([
			"...", "1", "...", "...", "3", "...",
		]);

		const onlyCommas = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: null,
				value: "file: \"@/code/example.py\"\nlines: \",,\"",
			},
			{ directory: vaultDir },
		);
		const commaLines = getLineSpans(onlyCommas.hastTree.children[0]).lines;
		expect(commaLines.map(l => textOf(l))).toEqual(["...", "..."]);
	});

	it("supports hl text/regex and alternative highlights", () => {
		const { hastTree, plugin } = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: "hl:foo,/bar\\d+/ warn:6",
				value: "file: \"@/code/example.py\"\nlines: \"1-6\"",
			},
			{
				directory: vaultDir,
				options: {
					alternativeHighlights: { warn: "rgba(255, 193, 7, 0.25)" },
				},
			},
		);

		const { lines } = getLineSpans(hastTree.children[0]);
		expect(lines[1].properties["data-highlighted-line"]).toBe("");
		expect(lines[3].properties["data-highlighted-line"]).toBe("");
		expect(lines[5].properties["data-code-styler-hl-warn"]).toBe("");
		expect(plugin.externalResources({ argv: { directory: vaultDir } }).css[0].content).toContain("data-code-styler-hl-warn");
	});

	it("respects fold, title=\"\" fallback, ref external link, ln:false, ln:N, and wrap", () => {
		const folded = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: "title=\"\" fold ln:false wrap ref:https://example.com/src.py",
				value: "file: \"@/code/example.py\"\nlines: \"1-2\"",
			},
			{ directory: vaultDir },
		);
		const { pre, code, lines, container } = getLineSpans(folded.hastTree.children[0]);
		expect(container.properties.open).toBeUndefined();
		expect(pre.properties["data-code-styler-wrap"]).toBe("wrap");
		expect(code.properties["data-code-styler-no-line-numbers"]).toBe("");
		expect(lines[0].properties["data-line-number"]).toBeUndefined();

		const summary = container.children[0];
		const titleSpan = summary.children.find(c => c.properties?.className?.includes("code-styler-header-title"));
		expect(titleSpan.children[0].tagName).toBe("a");
		expect(titleSpan.children[0].properties.href).toBe("https://example.com/src.py");

		const offsetRun = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: "ln:10",
				value: "file: \"@/code/script\"\nlanguage: shell",
			},
			{ directory: vaultDir },
		);
		expect(getLineSpans(offsetRun.hastTree.children[0]).lines.map(l => l.properties["data-line-number"])).toEqual(["10", "11"]);
	});

	it("resolves vault-relative, note-relative, and wikilink paths, and maps extensionless/.service files for Shiki", () => {
		const rootRel = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"code/script\"" },
			{ directory: vaultDir },
		);
		expect(rootRel.mdTree.children[0].children[0].lang).toBe("plaintext");

		const systemd = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"@/code/demo.service\"" },
			{ directory: vaultDir },
		);
		expect(systemd.mdTree.children[0].children[0].lang).toBe("ini");

		const noteRel = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"./sibling.txt\"" },
			{ directory: vaultDir, relativePath: "notes/test.md" },
		);
		expect(getLineSpans(noteRel.hastTree.children[0]).lines.map(l => textOf(l))).toEqual(["sibling line 1", "sibling line 2"]);

		const wiki = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"[[sibling.txt]]\"" },
			{ directory: vaultDir, relativePath: "notes/test.md" },
		);
		expect(getLineSpans(wiki.hastTree.children[0]).lines.map(l => textOf(l))).toEqual(["sibling line 1", "sibling line 2"]);
	});

	it("handles fallback rendering when syntax-highlighting did not run", () => {
		const { hastTree } = runQuartzPipeline(
			{
				type: "code",
				lang: "reference",
				meta: "{2}",
				value: "file: \"@/code/example.py\"\nlines: \"1-2,4\"",
			},
			{ directory: vaultDir, simulateShiki: false },
		);
		const { lines } = getLineSpans(hastTree.children[0]);
		expect(lines.map(l => [l.properties["data-line-number"] ?? "...", textOf(l)])).toEqual([
			["1", "def alpha():"],
			["2", "    return 1  # foo"],
			["...", "..."],
			["4", "    return 2  # bar42"],
		]);
		expect(lines[1].properties["data-highlighted-line"]).toBe("");
	});

	it("renders error alerts for missing files, path traversal, and invalid line ranges", () => {
		const missing = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"@/code/nope.py\"" },
			{ directory: vaultDir },
		);
		expect(missing.hastTree.children[0].properties.className).toContain("code-styler-error");
		expect(textOf(missing.hastTree.children[0])).toContain("Local File does not exist");

		const traversal = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"../../../etc/passwd\"" },
			{ directory: vaultDir },
		);
		expect(traversal.hastTree.children[0].properties.className).toContain("code-styler-error");

		const badLines = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"@/code/example.py\"\nlines: \"5-2\"" },
			{ directory: vaultDir },
		);
		expect(badLines.hastTree.children[0].properties.className).toContain("code-styler-error");
		expect(textOf(badLines.hastTree.children[0])).toContain("Invalid line range");
	});

	it("respects frontmatter code-styler-ignore and block ignore", () => {
		const fmIgnored = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: null, value: "file: \"@/code/example.py\"" },
			{ directory: vaultDir, frontmatter: { "code-styler-ignore": true } },
		);
		expect(fmIgnored.mdTree.children[0].type).toBe("code");

		const blockIgnored = runQuartzPipeline(
			{ type: "code", lang: "reference", meta: "ignore", value: "file: \"@/code/example.py\"" },
			{ directory: vaultDir },
		);
		expect(blockIgnored.mdTree.children[0].type).toBe("code");
	});

	it("renders ![[file|@... #...]] code embeds with shortest-path resolution, ellipses, highlights, and default line-number off", () => {
		const { hastTree } = runQuartzPipeline(
			{
				type: "paragraph",
				children: [{ type: "text", value: "![[config.json|@\"2,4-5\" #4]]" }],
			},
			{ directory: vaultDir },
		);

		const figure = hastTree.children[0];
		expect(figure.tagName).toBe("figure");
		const { code, lines, container } = getLineSpans(figure);
		expect(textOf(container.children[0])).toContain("JSON");
		expect(textOf(container.children[0])).toContain("config.json");
		expect(code.properties["data-code-styler-no-line-numbers"]).toBe("");
		expect(lines.map(l => textOf(l).trim())).toEqual(["\"a\": 1,", "...", "\"c\": 3,", "\"d\": 4,"]);
		expect(lines[2].properties["data-highlighted-line"]).toBe("");
		expect(lines[1].properties["data-code-styler-ellipsis"]).toBe("");
		expect(JSON.parse(code.properties["data-clipboard"])).toBe("  \"a\": 1,\n...\n  \"c\": 3,\n  \"d\": 4,");
	});

	it("respects ln:true, showEmbedLineNumbers, plain alias titles, and split markdown links in code embeds", () => {
		const numbered = runQuartzPipeline(
			{
				type: "paragraph",
				children: [{ type: "text", value: "![[code/example.py|@1-2,5 ln:true fold]]" }],
			},
			{ directory: vaultDir },
		);
		const { lines, container } = getLineSpans(numbered.hastTree.children[0]);
		expect(container.properties.open).toBeUndefined();
		expect(lines.map(l => l.properties["data-line-number"] ?? "...")).toEqual(["1", "2", "...", "5"]);

		const plainAlias = runQuartzPipeline(
			{
				type: "paragraph",
				children: [{ type: "text", value: "![[code/example.py|Configuration reader]]" }],
			},
			{ directory: vaultDir, options: { showEmbedLineNumbers: true } },
		);
		const plain = getLineSpans(plainAlias.hastTree.children[0]);
		expect(textOf(plain.container.children[0])).toContain("Configuration reader");
		expect(plain.lines[0].properties["data-line-number"]).toBe("1");

		const raw = "![[code/example.py|title:[Guide](notes/guide.md) @1-2]]";
		const linkedEmbed = runQuartzPipeline(
			{
				type: "paragraph",
				children: [
					{ type: "text", value: "![[code/example.py|title:", position: { start: { offset: 0 }, end: { offset: 25 } } },
					{ type: "link", url: "notes/guide.md", children: [{ type: "text", value: "Guide" }], position: { start: { offset: 25 }, end: { offset: 48 } } },
					{ type: "text", value: " @1-2]]", position: { start: { offset: 48 }, end: { offset: 55 } } },
				],
			},
			{ directory: vaultDir, fileValue: raw },
		);
		const linkedSummary = getLineSpans(linkedEmbed.hastTree.children[0]).container.children[0];
		const titleSpan = linkedSummary.children.find(c => c.properties?.className?.includes("code-styler-header-title"));
		expect(titleSpan.children[0].tagName).toBe("a");
		expect(titleSpan.children[0].properties.href).toBe("notes/guide.md");
		expect(textOf(titleSpan)).toBe("Guide");
	});

	it("splits paragraphs around code embeds while leaving native embeds and inline code untouched", () => {
		const mixed = runQuartzPipeline(
			[
				{
					type: "paragraph",
					children: [{ type: "text", value: "Before embed\n![[config.json|@1-2]]\nAfter embed" }],
				},
				{
					type: "paragraph",
					children: [{ type: "text", value: "![[漏洞分析.base]] ![[note.md#Heading]] ![[photo.png]]" }],
				},
				{
					type: "paragraph",
					children: [{ type: "inlineCode", value: "![[config.json|@1-2]]" }],
				},
			],
			{ directory: vaultDir },
		);

		expect(mixed.hastTree.children.map(c => c.tagName)).toEqual(["p", "figure", "p", "p", "p"]);
		expect(textOf(mixed.hastTree.children[0])).toBe("Before embed");
		expect(textOf(mixed.hastTree.children[2])).toBe("After embed");
		expect(textOf(mixed.hastTree.children[3])).toContain("![[漏洞分析.base]]");
		expect(textOf(mixed.hastTree.children[4])).toBe("![[config.json|@1-2]]");
	});

	it("renders Quartz OFM wikilink embedded MDAST nodes for code files while skipping native embeds", () => {
		const { hastTree } = runQuartzPipeline(
			[
				{
					type: "paragraph",
					children: [{
						type: "wikilink",
						embedded: true,
						path: "config.json",
						alias: "@\"2,4-5\" #4",
					}],
				},
				{
					type: "paragraph",
					children: [{
						type: "wikilink",
						embedded: true,
						path: "漏洞分析.base",
					}],
				},
			],
			{ directory: vaultDir },
		);

		expect(hastTree.children[0].tagName).toBe("figure");
		const { lines } = getLineSpans(hastTree.children[0]);
		expect(lines.map(l => textOf(l).trim())).toEqual(["\"a\": 1,", "...", "\"c\": 3,", "\"d\": 4,"]);
		expect(lines[2].properties["data-highlighted-line"]).toBe("");
		expect(hastTree.children[1].tagName).toBe("p");
	});

	it("renders error alerts for missing code embed files and malformed selectors", () => {
		const missing = runQuartzPipeline(
			{ type: "paragraph", children: [{ type: "text", value: "![[missing.py|@1-2]]" }] },
			{ directory: vaultDir },
		);
		expect(missing.hastTree.children[0].properties.className).toContain("code-styler-error");
		expect(textOf(missing.hastTree.children[0])).toContain("Local File does not exist");

		const invalid = runQuartzPipeline(
			{ type: "paragraph", children: [{ type: "text", value: "![[config.json|@bad]]" }] },
			{ directory: vaultDir },
		);
		expect(invalid.hastTree.children[0].properties.className).toContain("code-styler-error");
		expect(textOf(invalid.hastTree.children[0])).toContain("Invalid line range");
	});
});
