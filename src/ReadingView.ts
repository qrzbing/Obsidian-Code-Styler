import { Component, MarkdownSectionInformation, CachedMetadata, sanitizeHTMLToDom, FrontMatterCache, MarkdownRenderer } from "obsidian";
import { visitParents } from "unist-util-visit-parents";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";
import { ElementContent, Element } from "hast";

import CodeStylerPlugin from "./main";
import { SETTINGS_SOURCEPATH_PREFIX, TRANSITION_LENGTH } from "./Settings";
import { CodeblockParameters, getFileContentLines, isCodeblockIgnored, isLanguageIgnored, parseCodeblockSource } from "./Parsing/CodeblockParsing";
import { InlineCodeParameters, parseInlineCode } from "./Parsing/InlineCodeParsing";
import { LineRange } from "./Parsing/ReferenceParsing";
import { splitHighlightedLines } from "./Parsing/HighlightedLines";
import { createHeader, createInlineOpener, getLineClass as getLineClasses } from "./CodeblockDecorating";

export async function readingViewCodeblockDecoratingPostProcessor(element: HTMLElement, {sourcePath,getSectionInfo,frontmatter}: {sourcePath: string, getSectionInfo: (element: HTMLElement) => MarkdownSectionInformation | null, frontmatter: FrontMatterCache | undefined}, plugin: CodeStylerPlugin, editingEmbeds = false) {
	if (element.closest(".code-styler-rendering, .code-styler-embed")) return;
	const cache: CachedMetadata | null = plugin.app.metadataCache.getCache(sourcePath);
	if (!sourcePath || !element || (frontmatter ?? cache?.frontmatter)?.["code-styler-ignore"] === true)
		return;

	editingEmbeds = editingEmbeds || Boolean(element.matchParent(".cm-embed-block"));
	const specific = !element.querySelector(".view-content > *");
	const printing = Boolean(element.querySelector("div.print > *")) || Boolean(element.querySelector("div.slides > *"));
	if (printing && !plugin.settings.decoratePrint)
		return;

	const codeblockPreElements: Array<HTMLElement> = await getCodeblockPreElements(element,specific,editingEmbeds);
	if (codeblockPreElements.length === 0 && !(editingEmbeds && specific))
		return;

	const codeblockSectionInfo: MarkdownSectionInformation | null = getSectionInfo(codeblockPreElements[0]);
	if (codeblockSectionInfo && specific && !editingEmbeds)
		await renderSpecificReadingSection(codeblockPreElements,sourcePath,codeblockSectionInfo,plugin);
	else if (specific && sourcePath.startsWith(SETTINGS_SOURCEPATH_PREFIX))
		await renderSettings(codeblockPreElements,sourcePath,plugin);
	else if (specific && !printing)
		await retriggerProcessor(element,{sourcePath,getSectionInfo,frontmatter},plugin,editingEmbeds);
	else
		await renderDocument(codeblockPreElements,sourcePath,cache,editingEmbeds,printing,plugin);
}
export async function readingViewInlineDecoratingPostProcessor(element: HTMLElement, {sourcePath}: {sourcePath: string, getSectionInfo: (element: HTMLElement) => MarkdownSectionInformation | null, frontmatter: FrontMatterCache | undefined}, plugin: CodeStylerPlugin) {
	if (!sourcePath || !element)
		return;
	for (const inlineCodeElement of Array.from(element.querySelectorAll(":not(pre) > code"))) {
		await remakeInlineCode(inlineCodeElement as HTMLElement,plugin);
	}
}
export function destroyReadingModeElements(): void {
	document.querySelectorAll(".code-styler-pre-parent").forEach(codeblockPreParent => {
		codeblockPreParent.classList.remove("code-styler-pre-parent");
	});
	[
		...Array.from(document.querySelectorAll("pre.code-styler-pre div[class^='code-styler-header-container']")),
		...Array.from(document.querySelectorAll("pre.code-styler-pre div[class^='code-styler-line-number']")),
		...Array.from(document.querySelectorAll(":not(pre) > code span.code-styler-inline-opener")),
	].forEach(element => element.remove());
	document.querySelectorAll("pre.code-styler-pre").forEach((codeblockPreElement: HTMLElement) => {
		codeblockPreElement.classList.remove("code-styler-pre");
		codeblockPreElement.classList.remove("code-styler-folded");
		codeblockPreElement.style.removeProperty("--true-height");
		codeblockPreElement.style.removeProperty("--line-number-margin");
		codeblockPreElement.style.removeProperty("max-height");
		codeblockPreElement.style.removeProperty("white-space");
	});
	document.querySelectorAll("pre > code ~ code.language-output").forEach((executeCodeOutput: HTMLElement) => {
		executeCodeOutput.classList.remove("execute-code-output");
		executeCodeOutput.style.removeProperty("--true-height");
		executeCodeOutput.style.removeProperty("max-height");
	});
	document.querySelectorAll("pre > code:nth-of-type(1)").forEach((codeblockCodeElement: HTMLElement) => {
		codeblockCodeElement.style.removeProperty("--true-height");
		codeblockCodeElement.style.removeProperty("--line-wrapping");
		codeblockCodeElement.style.removeProperty("--line-active-wrapping");
		codeblockCodeElement.style.removeProperty("max-height");
		codeblockCodeElement.style.removeProperty("white-space");
		codeblockCodeElement.innerHTML = Array.from(codeblockCodeElement.querySelectorAll("code > [class*=\"code-styler-line\"]")).reduce((reconstructedCodeblockLines: Array<string>, codeblockLine: HTMLElement): Array<string> => {
			const codeblockLineText = (codeblockLine.firstChild as HTMLElement);
			if (codeblockLineText)
				reconstructedCodeblockLines.push(codeblockLineText.innerHTML);
			return reconstructedCodeblockLines;
		},[]).join("\n")+"\n";
	});
	document.querySelectorAll(":not(pre) > code").forEach((inlineCodeElement: HTMLElement) => {
		inlineCodeElement.classList.remove("code-styler-highlighted");
		inlineCodeElement.classList.remove("code-styler-highlight-ignore");
		inlineCodeElement.innerText = inlineCodeElement.getAttribute("parameters") + inlineCodeElement.innerText;
	});
}

export async function renderSpecificReadingSection(codeblockPreElements: Array<HTMLElement>, sourcePath: string, codeblockSectionInfo: MarkdownSectionInformation, plugin: CodeStylerPlugin) {
	const codeblocksParameters = (await parseCodeblockSource(Array.from({length: codeblockSectionInfo.lineEnd-codeblockSectionInfo.lineStart+1}, (_,num) => num + codeblockSectionInfo.lineStart).map((lineNumber)=>codeblockSectionInfo.text.split("\n")[lineNumber]),plugin,sourcePath)).codeblocksParameters;
	await remakeCodeblocks(codeblockPreElements, codeblocksParameters, sourcePath, true, false, plugin);
}
async function renderSettings(codeblockPreElements: Array<HTMLElement>, sourcePath: string, plugin: CodeStylerPlugin) {
	const codeblocksParameters = (await parseCodeblockSource(sourcePath.substring(SETTINGS_SOURCEPATH_PREFIX.length).split("\n"),plugin)).codeblocksParameters;
	await remakeCodeblocks(codeblockPreElements,codeblocksParameters,sourcePath,true,false,plugin);
}
async function renderDocument(codeblockPreElements: Array<HTMLElement>, sourcePath: string, cache: CachedMetadata | null, editingEmbeds: boolean, printing: boolean, plugin: CodeStylerPlugin) {
	const codeblocksParameters: Array<CodeblockParameters> = await getCodeblocksParameters(sourcePath,cache,plugin,editingEmbeds);
	await remakeCodeblocks(codeblockPreElements,codeblocksParameters,sourcePath,!printing,true,plugin);
}
async function retriggerProcessor(element: HTMLElement, context: {sourcePath: string, getSectionInfo: (element: HTMLElement) => MarkdownSectionInformation | null, frontmatter: FrontMatterCache | undefined}, plugin: CodeStylerPlugin, editingEmbeds: boolean) {
	if (element.matchParent("div.block-language-dataviewjs") && isCodeblockIgnored("dataviewjs",plugin.settings.processedCodeblocksWhitelist))
		return;
	await sleep(50);
	editingEmbeds = editingEmbeds || Boolean(element.matchParent(".cm-embed-block"));
	if (editingEmbeds || !element.classList.contains("admonition-content")) {
		const contentEl = element.matchParent(".view-content") ?? element.matchParent("div.print");
		if (contentEl !== null)
			await readingViewCodeblockDecoratingPostProcessor(contentEl as HTMLElement,context,plugin,editingEmbeds); // Re-render whole document
	}
}

export async function remakeCodeblocks(codeblockPreElements: Array<HTMLElement>, codeblocksParameters: Array<CodeblockParameters>, sourcePath: string, dynamic: boolean, skipStyled: boolean, plugin: CodeStylerPlugin, rendering?: {owner: Component, isCurrent: () => boolean}) {
	if (codeblockPreElements.length !== codeblocksParameters.length)
		return;
	for (const [key,codeblockPreElement] of Array.from(codeblockPreElements).entries()) {
		const codeblockParameters = codeblocksParameters[key];
		const codeblockCodeElement: HTMLElement | null = codeblockPreElement.querySelector("pre > code");
		if (!codeblockCodeElement)
			return;
		if (Array.from(codeblockCodeElement.classList).some(className => /^language-\S+/.test(className)))
			while(!codeblockCodeElement.classList.contains("is-loaded")) {
				if (rendering && !rendering.isCurrent()) return;
				await sleep(2);
			}
		if (skipStyled && codeblockCodeElement.querySelector("code [class*='code-styler-line']"))
			continue;
		if (isLanguageIgnored(codeblockParameters.language,plugin.settings.excludedLanguages) || codeblockParameters.ignore)
			continue;
		await remakeCodeblock(codeblockCodeElement,codeblockPreElement,codeblockParameters,sourcePath,dynamic,plugin,rendering?.owner);
	}
}

async function remakeCodeblock(codeblockCodeElement: HTMLElement, codeblockPreElement: HTMLElement, codeblockParameters: CodeblockParameters, sourcePath: string, dynamic: boolean, plugin: CodeStylerPlugin, owner: Component = plugin) {
	if (dynamic && owner === plugin)
		plugin.executeCodeMutationObserver.observe(codeblockPreElement,{childList: true,subtree: true,attributes: true,characterData: true}); // Add Execute Code Observer

	insertHeader(codeblockPreElement,codeblockParameters,sourcePath,plugin,dynamic,owner);

	codeblockPreElement.classList.add(...getPreClasses(codeblockParameters,dynamic));
	codeblockPreElement.setAttribute("defaultFold",codeblockParameters.fold.enabled.toString());
	if (codeblockPreElement.parentElement)
		codeblockPreElement.parentElement.classList.add("code-styler-pre-parent");

	if (!codeblockCodeElement.querySelector("code [class*='code-styler-line']")) // Ignore styled lines
		decorateCodeblockLines(codeblockCodeElement,codeblockParameters,sourcePath,plugin,owner);
}
async function remakeInlineCode(inlineCodeElement: HTMLElement, plugin: CodeStylerPlugin): Promise<void> {
	if (!plugin.settings.currentTheme.settings.inline.syntaxHighlight || inlineCodeElement.classList.contains("code-styler-inline"))
		return;
	const inlineCodeText = inlineCodeElement.innerText;
	const {parameters,text} = parseInlineCode(inlineCodeText);
	if (parameters) {
		inlineCodeElement.innerHTML = await getHighlightedHTML(parameters,text,plugin);
		inlineCodeElement.innerHTML = inlineCodeElement.innerHTML + "&ZeroWidthSpace;";
		inlineCodeElement.classList.add("code-styler-inline");
		const parameterString = inlineCodeText.substring(0,inlineCodeText.lastIndexOf(text));
		inlineCodeElement.setAttribute("parameters",parameterString); // Store parameter string as attribute so original text can be restored on plugin removal
		if (parameters.icon || parameters.title)
			inlineCodeElement.insertBefore(createInlineOpener(parameters,plugin.languageIcons),inlineCodeElement.childNodes[0]);
	} else if (!parameters && text) {
		inlineCodeElement.innerText = text;
		inlineCodeElement.classList.add("code-styler-inline");
	}
}

async function getCodeblockPreElements(element: HTMLElement, specific: boolean,editingEmbeds: boolean): Promise<Array<HTMLElement>> {
	let codeblockPreElements: Array<HTMLElement>;
	if (!editingEmbeds && !specific)
		codeblockPreElements = Array.from(element.querySelectorAll(".markdown-reading-view pre:not(.frontmatter)"));
	else if (editingEmbeds && !specific)
		codeblockPreElements = Array.from(element.querySelectorAll(".markdown-source-view .cm-embed-block pre:not(.frontmatter)"));
	else if (!editingEmbeds && specific) {
		codeblockPreElements = Array.from(element.querySelectorAll("pre:not(.frontmatter)"));
		const admonitionCodeElement = codeblockPreElements?.[0]?.querySelector("pre:not([class]) > code[class*=\"language-ad-\"]");
		if (admonitionCodeElement) {
			await sleep(50); //TODO
			codeblockPreElements = Array.from(element.querySelectorAll("pre:not(.frontmatter)"));
		}
	} else
		codeblockPreElements = [];
	return codeblockPreElements.filter(pre => !pre.closest(".code-styler-embed, .code-styler-fence-preview, .code-styler-rendering"));
}
async function getCodeblocksParameters(sourcePath: string, cache: CachedMetadata | null, plugin: CodeStylerPlugin, editingEmbeds: boolean): Promise<Array<CodeblockParameters>> {
	let codeblocksParameters: Array<CodeblockParameters> = [];
	const fileContentLines = await getFileContentLines(sourcePath,plugin);

	if (typeof cache?.sections !== "undefined") {
		for (const section of cache.sections) {
			if (!editingEmbeds || section.type === "code" || section.type === "callout") {
				const parsedCodeblocksParameters = await parseCodeblockSource(fileContentLines.slice(section.position.start.line,section.position.end.line+1),plugin,sourcePath);
				if (!editingEmbeds || parsedCodeblocksParameters.nested)
					codeblocksParameters = codeblocksParameters.concat(parsedCodeblocksParameters.codeblocksParameters);
			}
		}
	} else
		console.error(`Metadata cache not found for file: ${sourcePath}`);
	return codeblocksParameters;
}
function insertHeader(codeblockPreElement: HTMLElement, codeblockParameters: CodeblockParameters, sourcePath: string, plugin: CodeStylerPlugin, dynamic: boolean, owner: Component): void {
	const headerContainer = createHeader(codeblockParameters, plugin.settings.currentTheme.settings, sourcePath, plugin, owner);
	if (dynamic) {
		const copyButton = codeblockPreElement.querySelector(":scope > button.copy-code-button");
		if (copyButton)
			headerContainer.dataset.copyLabel = copyButton.textContent ?? "";
		headerContainer.addEventListener("click",(event)=>{
			if (!(event.target as HTMLElement)?.closest("a.internal-link, a.external-link, button"))
				void toggleFold(codeblockPreElement);
		});
	}
	codeblockPreElement.insertBefore(headerContainer,codeblockPreElement.childNodes[0]);
}
export function readingDocumentFold(contentEl: HTMLElement, fold?: boolean) {
	const codeblockPreElements = contentEl.querySelectorAll("pre.code-styler-pre");
	if (typeof fold === "undefined") //Return all blocks to original state
		codeblockPreElements.forEach((codeblockPreElement: HTMLElement)=>{toggleFold(codeblockPreElement,(codeblockPreElement.getAttribute("defaultFold")??"false")==="true");});
	else //Fold or unfold all blocks
		codeblockPreElements.forEach((codeblockPreElement: HTMLElement)=>{toggleFold(codeblockPreElement,fold);});
}
async function toggleFold(codeblockPreElement: HTMLElement, fold?: boolean): Promise<void> {
	if (codeblockPreElement.firstElementChild?.classList?.contains("code-styler-header-container-hidden"))
		return;
	codeblockPreElement.querySelectorAll("pre > code").forEach((codeblockCodeElement: HTMLElement)=>codeblockCodeElement.style.setProperty("max-height",`calc(${Math.ceil(codeblockCodeElement.scrollHeight+0.01)}px + var(--code-padding) * ${codeblockCodeElement.classList.contains("execute-code-output")?"3.5 + var(--header-separator-width)":"2"})`));
	codeblockPreElement.classList.add("hide-scroll");
	await sleep(1);
	if (typeof fold === "undefined")
		codeblockPreElement.classList.toggle("code-styler-folded");
	else
		codeblockPreElement.classList.toggle("code-styler-folded",fold);
	await sleep(TRANSITION_LENGTH);
	codeblockPreElement.querySelectorAll("pre > code").forEach((codeblockCodeElement: HTMLElement)=>codeblockCodeElement.style.removeProperty("max-height"));
	codeblockPreElement.classList.remove("hide-scroll");
}
function getPreClasses(codeblockParameters: CodeblockParameters, dynamic: boolean): Array<string> {
	const preClassList = ["code-styler-pre"];
	if (codeblockParameters.language)
		preClassList.push(`language-${codeblockParameters.language}`);
	if (dynamic) {
		if (codeblockParameters.fold.enabled)
			preClassList.push("code-styler-folded");
		if (codeblockParameters.lineUnwrap.alwaysEnabled)
			preClassList.push(codeblockParameters.lineUnwrap.activeWrap?"unwrapped-inactive":"unwrapped");
		else if (codeblockParameters.lineUnwrap.alwaysDisabled)
			preClassList.push("wrapped");
	}
	return preClassList;
}
function decorateCodeblockLines(codeblockCodeElement: HTMLElement, codeblockParameters: CodeblockParameters, sourcePath: string, plugin: CodeStylerPlugin, owner: Component): void {
	if (codeblockParameters.referenceLines) {
		// Highlight the full file before selecting rows to preserve multiline token context.
		const ranges = codeblockParameters.referenceLines.filter((line): line is LineRange => line !== "...");
		const lines = getCodeblockLines(codeblockCodeElement,sourcePath,plugin,ranges,owner);
		codeblockParameters.referenceLines.forEach(line => {
			if (line === "...") {
				const separator = createDiv({cls: "code-styler-line"});
				separator.appendChild(createDiv({cls: "code-styler-line-text", text: "..."}));
				codeblockCodeElement.appendChild(separator);
				return;
			}
			const [start, end] = line;
			for (let index = start - 1; index < Math.min(end, lines.length - 1); index++)
				insertLineWrapper(codeblockCodeElement,codeblockParameters,index+1,lines[index],plugin.settings.currentTheme.settings.codeblock.lineNumbers);
		});
		return;
	}
	let indentation = 0;
	getCodeblockLines(codeblockCodeElement,sourcePath,plugin,undefined,owner).forEach((line,index,codeblockLines) => {
		const currentIndentation = countTabs(line);
		if (currentIndentation > indentation) {
			//TODO (@mayurankv) Add fold to previous point
			indentation = currentIndentation;
		} else if (currentIndentation < indentation) {
			//TODO (@mayurankv) Close all folds to level of current indentation
			indentation = currentIndentation;
		}
		if (currentIndentation > 0) {
			//TODO (@mayurankv) Add indentation line
		}
		if (index !== codeblockLines.length-1)
			insertLineWrapper(codeblockCodeElement,codeblockParameters,index+1,line,plugin.settings.currentTheme.settings.codeblock.lineNumbers);
	});
}
function getCodeblockLines(codeblockCodeElement: HTMLElement, sourcePath: string, plugin: CodeStylerPlugin, ranges: Array<LineRange> | undefined, owner: Component): Array<string> {
	const {lines, lineCount} = splitHighlightedLines(codeblockCodeElement.innerHTML,ranges);
	const codeblockLines = new Array<string>(lineCount);
	for (const [lineNumber, tree] of lines) {
		visitParents(tree,["element"],(node)=>{
			if (node.type === "element" && Array.isArray(node.properties.className) && node.properties.className.includes("comment")) {
				node.children = node.children.reduce((result: Array<ElementContent>, child: ElementContent): Array<ElementContent> => {
					if (child.type !== "text")
						result.push(child);
					else
						result = convertCommentLinks(result,child.value,sourcePath,plugin,owner);
					return result;
				},[]);
			}
		});
		codeblockLines[lineNumber-1] = toHtml(tree);
	}
	codeblockCodeElement.innerHTML = "";
	return lineCount === 1 ? ["",""] : codeblockLines;
}
function convertCommentLinks(result: Array<ElementContent>, commentText: string, sourcePath: string, plugin: CodeStylerPlugin, owner: Component): Array<ElementContent> {
	const linkMatches = [...commentText.matchAll(/(?:\[\[[^\]|\r\n]+?(?:\|[^\]|\r\n]+?)?\]\]|\[.*?\]\(.+\))/g)].reverse();
	const newChildren = linkMatches.reduce((result: Array<ElementContent>, linkMatch: RegExpMatchArray): Array<ElementContent> => {
		if (typeof linkMatch?.index === "undefined")
			return result;
		const ending = commentText.slice(linkMatch.index + linkMatch[0].length);
		result.push({type: "text",value: ending});
		const linkText = commentText.slice(linkMatch.index, linkMatch.index + linkMatch[0].length);
		const linkContainer = createDiv();
		MarkdownRenderer.render(plugin.app, linkText, linkContainer, sourcePath, owner);
		const linkChild = (fromHtml(linkContainer.innerHTML,{fragment: true})?.children?.[0] as Element)?.children?.[0];
		result.push(linkChild);
		commentText = commentText.slice(0, linkMatch.index);
		return result;
	},[]).reverse();
	return [...result, ...[{type: "text",value: commentText} as ElementContent,...newChildren]];
}
function insertLineWrapper(codeblockCodeElement: HTMLElement, codeblockParameters: CodeblockParameters, lineNumber: number, line: string, showLineNumbers: boolean): void {
	const lineWrapper = document.createElement("div");
	codeblockCodeElement.appendChild(lineWrapper);
	getLineClasses(codeblockParameters,lineNumber,line).forEach((lineClass) => lineWrapper.classList.add(lineClass));
	if ((showLineNumbers && !codeblockParameters.lineNumbers.alwaysDisabled) || codeblockParameters.lineNumbers.alwaysEnabled)
		lineWrapper.appendChild(createDiv({cls: "code-styler-line-number", text: (lineNumber+codeblockParameters.lineNumbers.offset).toString()}));
	lineWrapper.appendChild(createDiv({cls: "code-styler-line-text", text: sanitizeHTMLToDom(line !== "" ? line : "<br>")}));
}
function countTabs(text: string): number {
	//TODO (@mayurankv) Make work with space indentation too
	let count = 0;
	let index = 0;
	while (text.charAt(index++) === "\t")
		count++;
	return count;
}
async function getHighlightedHTML(parameters: InlineCodeParameters, text: string, plugin: CodeStylerPlugin): Promise<string> {
	const temporaryRenderingContainer = createDiv();
	MarkdownRenderer.render(plugin.app,["```",parameters.language,"\n",text,"\n","```"].join(""),temporaryRenderingContainer,"",plugin);
	const renderedCodeElement = temporaryRenderingContainer.querySelector("code");
	if (!renderedCodeElement)
		return "ERROR: Could not render highlighted code";
	while(plugin.settings.currentTheme.settings.inline.syntaxHighlight && !renderedCodeElement.classList.contains("is-loaded"))
		await sleep(2);
	return renderedCodeElement.innerHTML;
}

export const executeCodeMutationObserver = new MutationObserver((mutations) => {
	mutations.forEach((mutation: MutationRecord) => {
		if (mutation.type === "childList" && (mutation.target as HTMLElement).tagName === "PRE") { // Add execute code output
			const executeCodeOutput = (mutation.target as HTMLElement).querySelector("pre > code ~ code.language-output") as HTMLElement;
			if (executeCodeOutput)
				executeCodeOutput.classList.add("execute-code-output");
		}
	});
});
