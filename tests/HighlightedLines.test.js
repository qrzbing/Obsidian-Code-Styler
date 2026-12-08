import { describe, expect, it } from "vitest";
import { toHtml } from "hast-util-to-html";
import { splitHighlightedLines } from "../src/Parsing/HighlightedLines";

describe("highlighted source lines", () => {
	it("retains nested multiline tokens and blank lines in selected rows", () => {
		const {lines, lineCount} = splitHighlightedLines('<span class="token comment">open\n\ninner <span class="token string">value\nlast</span> tail\n</span>\n', [[2,4]]);
		expect(lineCount).toBe(6);
		expect([...lines.keys()]).toEqual([2,3,4]);
		expect([...lines.values()].map(line => toHtml(line))).toEqual([
			'<span class="token comment"></span>',
			'<span class="token comment">inner <span class="token string">value</span></span>',
			'<span class="token comment"><span class="token string">last</span> tail</span>',
		]);
	});

	it("keeps sibling tokens, empty elements and trailing source lines", () => {
		const {lines, lineCount} = splitHighlightedLines('<span class="empty"></span><span class="token">first\nsecond</span> tail\n\n');
		expect(lineCount).toBe(4);
		expect([...lines.values()].map(line => toHtml(line))).toEqual([
			'<span class="empty"></span><span class="token">first</span>',
			'<span class="token">second</span> tail',
			"",
			"",
		]);
	});

	it("selects the union of out-of-order and overlapping ranges without changing the ranges", () => {
		const ranges = [[4,8],[2,3],[3,4],[2,2]];
		const {lines, lineCount} = splitHighlightedLines("one\ntwo\nthree\nfour\n",ranges);
		expect(lineCount).toBe(5);
		expect([...lines.keys()]).toEqual([2,3,4,5]);
		expect(ranges).toEqual([[4,8],[2,3],[3,4],[2,2]]);
		expect(splitHighlightedLines("one\ntwo\n",[[9,10]]).lines.size).toBe(0);
	});

	it("preserves escaped code as text and handles explicit line breaks", () => {
		const {lines, lineCount} = splitHighlightedLines('<span class="token">&lt;tag&gt; &amp; "quoted"<br>next</span>\n');
		expect(lineCount).toBe(3);
		expect(lines.get(1).children[0].children[0].value).toBe('<tag> & "quoted"');
		expect(toHtml(lines.get(2))).toBe('<span class="token">next</span>');
	});

	it("constructs only selected rows from a long multiline token", () => {
		const {lines, lineCount} = splitHighlightedLines('<span class="token comment">' + "comment\n".repeat(1000) + "</span>",[[991,1000]]);
		expect(lineCount).toBe(1001);
		expect(lines.size).toBe(10);
		expect([...lines.values()].map(line => toHtml(line))).toEqual(Array(10).fill('<span class="token comment">comment</span>'));
	});
});
