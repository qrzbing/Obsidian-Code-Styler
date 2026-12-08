import { Element, ElementContent, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import { LineRange } from "./ReferenceParsing";

export function splitHighlightedLines(html: string, ranges?: Array<LineRange>): {lines: Map<number, Root>, lineCount: number} {
	const tree = fromHtml(html,{fragment: true});
	const selection = ranges?.slice().sort((a,b) => a[0]-b[0]);
	const lines = new Map<number, Root>();
	const ancestors: Array<Element> = [];
	const copies = new Map<Element, Element>();
	let lineNumber = 1;
	let rangeIndex = 0;
	function getParent(): Root | Element | undefined {
		while (selection && rangeIndex < selection.length && selection[rangeIndex][1] < lineNumber)
			rangeIndex++;
		if (selection && (!selection[rangeIndex] || selection[rangeIndex][0] > lineNumber))
			return;
		let parent: Root | Element | undefined = lines.get(lineNumber);
		if (!parent) {
			parent = {type: "root", children: []};
			lines.set(lineNumber,parent);
		}
		for (const ancestor of ancestors) {
			let copy = copies.get(ancestor);
			if (!copy) {
				copy = {...ancestor, children: []};
				copies.set(ancestor,copy);
				parent.children.push(copy);
			}
			parent = copy;
		}
		return parent;
	}
	function nextLine(): void {
		lineNumber++;
		copies.clear();
		getParent();
	}
	function visit(node: ElementContent): void {
		if (node.type === "text") {
			const fragments = node.value.split("\n");
			fragments.forEach((value,index) => {
				if (index > 0)
					nextLine();
				if (value !== "")
					getParent()?.children.push({...node, value});
			});
		} else if (node.type === "element" && node.tagName === "br")
			nextLine();
		else if (node.type === "element") {
			ancestors.push(node);
			getParent();
			node.children.forEach(visit);
			ancestors.pop();
		} else
			getParent()?.children.push(node);
	}
	getParent();
	tree.children.forEach(visit);
	return {lines, lineCount: lineNumber};
}
