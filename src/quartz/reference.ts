import * as fs from "fs";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import {
	CoreCodeblockParameters,
	isLineNumberingEnabled,
	parseCodeblockParametersCore,
} from "../core/CodeblockParams";
import {
	codeEmbedTarget,
	parseCodeEmbedOptionsCore,
	resolveCodeEmbedLanguageByExtension,
} from "../core/EmbedParams";
import { buildDisplayRows } from "../core/LinePlan";
import { LOCAL_PREFIX, normalizeVaultPath, resolveLocalReferencePath } from "../core/PathResolution";
import {
	ReferenceLine,
	buildReferenceCopyText,
	normalizeLineEndings,
	parseReferenceParametersWithYaml,
} from "../core/ReferenceParams";
import { LANGUAGE_NAMES } from "../Settings";
import {
	CodeStylerQuartzOptions,
	HastElement,
	HastElementContent,
	HastRootNode,
	MdastNode,
	QuartzBuildCtx,
	QuartzVFile,
	SerializedDisplayRow,
	SerializedReferenceRenderPlan,
} from "./types";

const REF_WRAPPER_ATTR = "data-code-styler-ref-id";

const SHIKI_LANGUAGE_FALLBACKS: Record<string, string> = {
	service: "ini",
	socket: "ini",
	timer: "ini",
	mount: "ini",
	target: "ini",
	conf: "ini",
	cfg: "ini",
};

interface ResolvedSourceFile {
	absolutePath: string;
	vaultPath: string;
	content: string;
	externalUrl?: string;
	externalTitle?: string;
}

function getDisplayLanguageTag(language: string): string {
	const key = language.toLowerCase();
	if (!key)
		return "";
	return LANGUAGE_NAMES[key] ?? (key.charAt(0).toUpperCase() + key.slice(1));
}

function getShikiLanguage(language: string): string {
	const normalized = language.trim().toLowerCase();
	if (!normalized)
		return "plaintext";
	return SHIKI_LANGUAGE_FALLBACKS[normalized] ?? normalized;
}

function idExternalReference(fileLink: string): { id: string; website: string } {
	const linkInfo = /^https?:\/\/(.+)\.com\/(.+)$/.exec(fileLink);
	if (!linkInfo?.[1] || !linkInfo?.[2])
		throw Error(`Unsupported remote reference URL: ${fileLink}`);
	return { id: [linkInfo[1], ...linkInfo[2].split("/")].join("-"), website: linkInfo[1] };
}

function ensureInsideRoot(rootDir: string, candidatePath: string): string {
	const resolvedRoot = path.resolve(rootDir);
	const resolvedCandidate = path.resolve(candidatePath);
	const relative = path.relative(resolvedRoot, resolvedCandidate);
	if (relative.startsWith("..") || path.isAbsolute(relative))
		throw Error("Path references outside vault, too many \"../\"s used");
	return resolvedCandidate;
}

function collectVaultFiles(rootDir: string): Array<string> {
	const files: Array<string> = [];
	const queue: Array<string> = [rootDir];
	while (queue.length > 0) {
		const currentDir = queue.shift() as string;
		let entries: Array<fs.Dirent>;
		try {
			entries = fs.readdirSync(currentDir, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			if (entry.name.startsWith("."))
				continue;
			const fullPath = path.join(currentDir, entry.name);
			if (entry.isDirectory()) {
				queue.push(fullPath);
			} else if (entry.isFile()) {
				files.push(path.relative(rootDir, fullPath).split(path.sep).join("/"));
			}
		}
	}
	files.sort();
	return files;
}

function sharedDirPrefixLength(a: string, b: string): number {
	const aParts = a.split("/").slice(0, -1);
	const bParts = b.split("/").slice(0, -1);
	let shared = 0;
	while (shared < aParts.length && shared < bParts.length && aParts[shared] === bParts[shared])
		shared++;
	return shared;
}

class VaultFileIndex {
	private cachedFiles: Array<string> | null = null;

	constructor(private readonly rootDir: string) {}

	private getFiles(): Array<string> {
		if (!this.cachedFiles)
			this.cachedFiles = collectVaultFiles(this.rootDir);
		return this.cachedFiles;
	}

	resolveWikilink(target: string, relativeSourcePath: string): string | null {
		const normalizedTarget = target.trim().replace(/\\/g, "/").replace(/^\/+/, "");
		if (!normalizedTarget)
			return null;

		// 1. Direct vault-root path
		try {
			const cleanDirect = normalizeVaultPath(normalizedTarget);
			const directAbs = ensureInsideRoot(this.rootDir, path.join(this.rootDir, cleanDirect));
			if (fs.existsSync(directAbs) && fs.statSync(directAbs).isFile())
				return cleanDirect;
		} catch {
			// Ignore traversal attempts and fall through
		}

		// 2. Relative to the current note's directory
		if (relativeSourcePath) {
			try {
				const noteDir = path.posix.dirname(relativeSourcePath);
				const relCandidate = normalizeVaultPath(noteDir === "." ? normalizedTarget : `${noteDir}/${normalizedTarget}`);
				const relAbs = ensureInsideRoot(this.rootDir, path.join(this.rootDir, relCandidate));
				if (fs.existsSync(relAbs) && fs.statSync(relAbs).isFile())
					return relCandidate;
			} catch {
				// Ignore invalid relative paths
			}
		}

		// 3. Shortest/suffix match across vault (prefer longest shared prefix with note, then shortest path)
		const suffix = `/${normalizedTarget}`;
		const matches = this.getFiles().filter(
			relPosix => relPosix === normalizedTarget || relPosix.endsWith(suffix),
		);
		if (matches.length === 0)
			return null;
		if (matches.length === 1)
			return matches[0];

		matches.sort((a, b) => {
			const sharedDiff =
				sharedDirPrefixLength(b, relativeSourcePath) - sharedDirPrefixLength(a, relativeSourcePath);
			if (sharedDiff !== 0)
				return sharedDiff;
			const depthDiff = a.split("/").length - b.split("/").length;
			if (depthDiff !== 0)
				return depthDiff;
			return a.localeCompare(b);
		});
		return matches[0];
	}
}

function resolveReferenceSource(
	rawFilePath: string,
	contentRoot: string,
	relativeSourcePath: string,
	options: CodeStylerQuartzOptions,
	vaultIndex: VaultFileIndex,
): ResolvedSourceFile {
	const trimmed = rawFilePath.trim();

	if (/^https?:\/\//.test(trimmed)) {
		const { id } = idExternalReference(trimmed);
		const cacheBase = path.resolve(contentRoot, options.externalReferenceCacheDir);
		const cachedFile = path.join(cacheBase, id);
		const cachedInfo = `${cachedFile}-info.json`;
		if (!fs.existsSync(cachedFile))
			throw Error(`Remote reference is not cached locally: ${trimmed}`);
		let externalTitle: string | undefined;
		let displayUrl = trimmed;
		if (fs.existsSync(cachedInfo)) {
			try {
				const info = JSON.parse(fs.readFileSync(cachedInfo, "utf-8")) as { title?: string; displayUrl?: string; url?: string };
				externalTitle = info.title || undefined;
				displayUrl = info.displayUrl || info.url || trimmed;
			} catch {
				// ignore malformed sidecar info
			}
		}
		return {
			absolutePath: cachedFile,
			vaultPath: path.posix.basename(trimmed.split("?")[0]),
			content: fs.readFileSync(cachedFile, "utf-8"),
			externalUrl: displayUrl,
			externalTitle,
		};
	}

	if (trimmed.startsWith("[[") && trimmed.endsWith("]]")) {
		const inner = trimmed.slice(2, -2).split("|")[0];
		const matched = vaultIndex.resolveWikilink(inner, relativeSourcePath);
		if (!matched)
			throw Error(`Local File does not exist for wikilink ${trimmed}`);
		const absolutePath = ensureInsideRoot(contentRoot, path.join(contentRoot, matched));
		return {
			absolutePath,
			vaultPath: matched,
			content: fs.readFileSync(absolutePath, "utf-8"),
		};
	}

	// Match Obsidian Code Styler behavior: first resolve relative to vault root
	// (Referencing.ts passes "" as sourcePath), then fall back to note-relative path.
	let vaultPath: string;
	let absolutePath: string;
	if (trimmed.startsWith(LOCAL_PREFIX)) {
		vaultPath = resolveLocalReferencePath(trimmed, "");
		absolutePath = ensureInsideRoot(contentRoot, path.join(contentRoot, vaultPath));
	} else {
		let rootCandidatePath: string | null = null;
		try {
			const rootVaultPath = resolveLocalReferencePath(trimmed, "");
			const candidate = ensureInsideRoot(contentRoot, path.join(contentRoot, rootVaultPath));
			if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
				vaultPath = rootVaultPath;
				absolutePath = candidate;
				rootCandidatePath = candidate;
			}
		} catch {
			// Fall through to note-relative resolution
		}

		if (!rootCandidatePath) {
			vaultPath = resolveLocalReferencePath(trimmed, relativeSourcePath);
			absolutePath = ensureInsideRoot(contentRoot, path.join(contentRoot, vaultPath));
		}
	}

	if (!fs.existsSync(absolutePath!) || !fs.statSync(absolutePath!).isFile())
		throw Error(`Local File does not exist at ${vaultPath!}`);

	return {
		absolutePath: absolutePath!,
		vaultPath: vaultPath!,
		content: fs.readFileSync(absolutePath!, "utf-8"),
	};
}

function buildErrorMdastNode(message: string): MdastNode {
	return {
		type: "codeStylerError",
		data: {
			hName: "div",
			hProperties: {
				className: ["code-styler-error"],
				role: "alert",
			},
		},
		children: [
			{
				type: "paragraph",
				children: [
					{
						type: "strong",
						children: [{ type: "text", value: "Code Styler Reference Error: " }],
					},
					{
						type: "text",
						value: message,
					},
				],
			},
		],
	};
}

function resolveWrapMode(
	parameters: CoreCodeblockParameters,
	defaultUnwrap: boolean,
): "wrap" | "unwrap" | "unwrap-inactive" {
	if (parameters.lineUnwrap.alwaysDisabled)
		return "wrap";
	if (parameters.lineUnwrap.alwaysEnabled)
		return parameters.lineUnwrap.activeWrap ? "unwrap-inactive" : "unwrap";
	return defaultUnwrap ? "unwrap" : "wrap";
}

function resolveLink(
	parameters: CoreCodeblockParameters,
	resolvedSource: ResolvedSourceFile,
): { href?: string; external?: boolean } {
	if (parameters.reference) {
		const isExternal = /^(?:https?|mailto|file|zotero):\/\//.test(parameters.reference);
		return {
			href: parameters.reference,
			external: isExternal,
		};
	}
	if (resolvedSource.externalUrl) {
		return {
			href: resolvedSource.externalUrl,
			external: true,
		};
	}
	return {};
}

function serializeInlineMdast(node: MdastNode): string {
	if (node.type === "text")
		return node.value ?? "";
	if (node.type === "link") {
		const label = (node.children ?? []).map(serializeInlineMdast).join("");
		return `[${label}](${node.url ?? ""})`;
	}
	if (node.type === "emphasis")
		return `*${(node.children ?? []).map(serializeInlineMdast).join("")}*`;
	if (node.type === "strong")
		return `**${(node.children ?? []).map(serializeInlineMdast).join("")}**`;
	if (Array.isArray(node.children))
		return node.children.map(serializeInlineMdast).join("");
	return node.value ?? "";
}

function isBlankInlineRun(nodes: Array<MdastNode>): boolean {
	return nodes.every(node => node.type === "text" && (node.value ?? "").trim() === "");
}

function buildRenderedBlockNode(
	file: QuartzVFile,
	id: string,
	resolvedSource: ResolvedSourceFile,
	parameters: CoreCodeblockParameters,
	language: string,
	lines: Array<ReferenceLine> | undefined,
	defaultLineNumbers: boolean,
	options: CodeStylerQuartzOptions,
): MdastNode {
	const normalizedContent = normalizeLineEndings(resolvedSource.content);
	const contentForHighlight = normalizedContent.endsWith("\n")
		? normalizedContent.slice(0, -1)
		: normalizedContent;
	const sourceLines = contentForHighlight.split("\n");

	if (lines) {
		parameters.referenceLines = lines;
		parameters.lineNumbers.offset = 0;
	}
	if (parameters.title === "")
		parameters.title = resolvedSource.externalTitle ?? path.posix.basename(resolvedSource.vaultPath);
	parameters.language = language;

	const copyText = lines
		? buildReferenceCopyText(normalizedContent, lines)
		: contentForHighlight;
	const displayRows = buildDisplayRows(sourceLines, parameters);
	const showLineNumbers = isLineNumberingEnabled(parameters, defaultLineNumbers);
	const shikiLanguage = getShikiLanguage(language);
	const link = resolveLink(parameters, resolvedSource);

	const plan: SerializedReferenceRenderPlan = {
		id,
		title: parameters.title,
		titleTooltip: resolvedSource.externalUrl ?? resolvedSource.vaultPath,
		linkHref: link.href,
		linkExternal: link.external,
		displayLanguage: getDisplayLanguageTag(language),
		shikiLanguage,
		showLineNumbers,
		foldEnabled: parameters.fold.enabled,
		foldPlaceholder: parameters.fold.placeholder || options.foldPlaceholder,
		wrapMode: resolveWrapMode(parameters, options.unwrapLines),
		copyText,
		rows: displayRows as Array<SerializedDisplayRow>,
		hasReferenceLines: Boolean(lines),
	};

	if (!file.data.codeStylerReferences)
		file.data.codeStylerReferences = {};
	file.data.codeStylerReferences[id] = plan;

	const replacementCodeNode: MdastNode = {
		type: "code",
		lang: shikiLanguage,
		meta: null,
		value: contentForHighlight,
	};

	return {
		type: "codeStylerReference",
		data: {
			hName: "div",
			hProperties: {
				[REF_WRAPPER_ATTR]: id,
			},
		},
		children: [replacementCodeNode],
	};
}

export function createRemarkReferencePlugin(ctx: QuartzBuildCtx, options: CodeStylerQuartzOptions) {
	const alternativeNames = new Set(Object.keys(options.alternativeHighlights));
	const contentRoot = path.resolve(ctx.argv.directory);
	const vaultIndex = new VaultFileIndex(contentRoot);

	return () => {
		return (tree: MdastNode, file: QuartzVFile) => {
			if (file.data.frontmatter?.["code-styler-ignore"] === true)
				return;

			const relativeSourcePath = (file.data.relativePath ?? "").replace(/\\/g, "/");
			const fileSource = typeof file.value === "string"
				? file.value
				: (file.value ? Buffer.from(file.value).toString("utf-8") : undefined);
			let refCounter = 0;

			const tryBuildCodeEmbedNode = (inner: string): MdastNode | null => {
				const target = codeEmbedTarget(inner);
				if (!target)
					return null;

				const matchedPath = vaultIndex.resolveWikilink(target.path, relativeSourcePath);
				const language = resolveCodeEmbedLanguageByExtension(matchedPath ?? target.path);
				if (!language)
					return null;

				try {
					const parsed = parseCodeEmbedOptionsCore(target.alias, language, alternativeNames);
					if (parsed.parameters.ignore)
						return null;
					if (!matchedPath)
						throw Error(`Local File does not exist at ${target.path}`);

					const absolutePath = ensureInsideRoot(contentRoot, path.join(contentRoot, matchedPath));
					const resolvedSource: ResolvedSourceFile = {
						absolutePath,
						vaultPath: matchedPath,
						content: fs.readFileSync(absolutePath, "utf-8"),
					};
					return buildRenderedBlockNode(
						file,
						`ref-${++refCounter}`,
						resolvedSource,
						parsed.parameters,
						language,
						parsed.lines,
						options.showEmbedLineNumbers,
						options,
					);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					return buildErrorMdastNode(message);
				}
			};

			const splitParagraphWithCodeEmbeds = (paragraph: MdastNode): Array<MdastNode> | null => {
				const children = paragraph.children;
				if (!Array.isArray(children) || children.length === 0)
					return null;

				const blocks: Array<MdastNode> = [];
				let pendingInline: Array<MdastNode> = [];
				let replacedAny = false;

				const flushPendingInline = () => {
					if (pendingInline.length === 0)
						return;
					if (!isBlankInlineRun(pendingInline)) {
						const trimmedNodes = [...pendingInline];
						const first = trimmedNodes[0];
						if (first.type === "text" && typeof first.value === "string")
							trimmedNodes[0] = { ...first, value: first.value.replace(/^\s+/, "") };
						const last = trimmedNodes[trimmedNodes.length - 1];
						if (last.type === "text" && typeof last.value === "string")
							trimmedNodes[trimmedNodes.length - 1] = { ...last, value: last.value.replace(/\s+$/, "") };
						if (!isBlankInlineRun(trimmedNodes))
							blocks.push({ type: "paragraph", children: trimmedNodes });
					}
					pendingInline = [];
				};

				for (let childIndex = 0; childIndex < children.length; childIndex++) {
					const child = children[childIndex];

					// Quartz's ObsidianFlavoredMarkdown (remarkObsidian) tokenizes ![[...]] into
					// `wikilink` MDAST nodes with `embedded: true` during the parse phase.
					if (child.type === "wikilink" && child.embedded) {
						let rawInner: string | undefined;
						if (
							fileSource !== undefined &&
							typeof child.position?.start?.offset === "number" &&
							typeof child.position?.end?.offset === "number"
						) {
							const slice = fileSource.slice(child.position.start.offset, child.position.end.offset);
							if (slice.startsWith("![[") && slice.endsWith("]]"))
								rawInner = slice.slice(3, -2);
						}
						if (rawInner === undefined) {
							const targetPart = `${child.path ?? ""}${child.heading ? `#${child.heading}` : ""}`;
							rawInner = child.alias ? `${targetPart}|${child.alias}` : targetPart;
						}
						const embedBlock = tryBuildCodeEmbedNode(rawInner);
						if (embedBlock) {
							flushPendingInline();
							blocks.push(embedBlock);
							replacedAny = true;
							continue;
						}
						pendingInline.push(child);
						continue;
					}

					if (child.type !== "text" || typeof child.value !== "string" || !child.value.includes("![[")) {
						pendingInline.push(child);
						continue;
					}

					let text = child.value;
					let cursor = 0;
					let consumedEndChild = childIndex;

					while (cursor < text.length) {
						const openIdx = text.indexOf("![[", cursor);
						if (openIdx === -1) {
							const rest = text.slice(cursor);
							if (rest)
								pendingInline.push({ type: "text", value: rest });
							break;
						}

						const beforeOpen = text.slice(cursor, openIdx);
						const sameNodeClose = text.indexOf("]]", openIdx + 3);

						if (sameNodeClose !== -1 && !text.slice(openIdx + 3, sameNodeClose).includes("\n")) {
							const inner = text.slice(openIdx + 3, sameNodeClose);
							const embedBlock = !inner.includes("[[") ? tryBuildCodeEmbedNode(inner) : null;
							if (embedBlock) {
								if (beforeOpen)
									pendingInline.push({ type: "text", value: beforeOpen });
								flushPendingInline();
								blocks.push(embedBlock);
								replacedAny = true;
								cursor = sameNodeClose + 2;
								continue;
							}
							pendingInline.push({ type: "text", value: text.slice(cursor, sameNodeClose + 2) });
							cursor = sameNodeClose + 2;
							continue;
						}

						// Handle embeds split across multiple inline MDAST nodes (e.g. title:[Guide](notes/guide.md))
						let closeChildIndex = -1;
						let closeIdx = -1;
						for (let scanIndex = consumedEndChild + 1; scanIndex < children.length; scanIndex++) {
							const scanNode = children[scanIndex];
							if (scanNode.type === "inlineCode")
								break;
							if (scanNode.type === "text" && typeof scanNode.value === "string") {
								const foundClose = scanNode.value.indexOf("]]");
								if (foundClose !== -1) {
									closeChildIndex = scanIndex;
									closeIdx = foundClose;
									break;
								}
							}
						}

						if (closeChildIndex !== -1) {
							const openChild = children[consumedEndChild];
							const closeChild = children[closeChildIndex];
							let rawInner: string;
							if (
								fileSource !== undefined &&
								typeof openChild.position?.start?.offset === "number" &&
								typeof closeChild.position?.start?.offset === "number"
							) {
								const rawStart = openChild.position.start.offset + openIdx + 3;
								const rawEnd = closeChild.position.start.offset + closeIdx;
								rawInner = fileSource.slice(rawStart, rawEnd);
							} else {
								const middle = children
									.slice(consumedEndChild + 1, closeChildIndex)
									.map(serializeInlineMdast)
									.join("");
								rawInner = text.slice(openIdx + 3) + middle + (closeChild.value ?? "").slice(0, closeIdx);
							}

							const embedBlock =
								!rawInner.includes("\n") && !rawInner.includes("[[")
									? tryBuildCodeEmbedNode(rawInner)
									: null;

							if (embedBlock) {
								if (beforeOpen)
									pendingInline.push({ type: "text", value: beforeOpen });
								flushPendingInline();
								blocks.push(embedBlock);
								replacedAny = true;
								consumedEndChild = closeChildIndex;
								text = closeChild.value ?? "";
								cursor = closeIdx + 2;
								continue;
							}
						}

						pendingInline.push({ type: "text", value: text.slice(cursor, openIdx + 3) });
						cursor = openIdx + 3;
					}

					childIndex = consumedEndChild;
				}

				if (!replacedAny)
					return null;
				flushPendingInline();
				return blocks;
			};

			const transformChildren = (parent: MdastNode) => {
				if (!Array.isArray(parent.children))
					return;

				for (let index = 0; index < parent.children.length; index++) {
					const node = parent.children[index];
					if (node.type === "code" && typeof node.lang === "string" && node.lang.toLowerCase() === "reference") {
						const fenceHeader = `\`\`\`reference${node.meta ? ` ${node.meta}` : ""}`;
						const parameters = parseCodeblockParametersCore(fenceHeader, alternativeNames);
						if (parameters.ignore)
							continue;

						try {
							const refParams = parseReferenceParametersWithYaml(node.value ?? "", parseYaml);
							const resolvedSource = resolveReferenceSource(
								refParams.filePath,
								contentRoot,
								relativeSourcePath,
								options,
								vaultIndex,
							);
							parent.children[index] = buildRenderedBlockNode(
								file,
								`ref-${++refCounter}`,
								resolvedSource,
								parameters,
								refParams.language,
								refParams.lines,
								options.showLineNumbers,
								options,
							);
						} catch (error) {
							const message = error instanceof Error ? error.message : String(error);
							parent.children[index] = buildErrorMdastNode(message);
						}
						continue;
					}

					if (options.enableCodeEmbeds && node.type === "paragraph") {
						const replacementBlocks = splitParagraphWithCodeEmbeds(node);
						if (replacementBlocks) {
							parent.children.splice(index, 1, ...replacementBlocks);
							index += replacementBlocks.length - 1;
							continue;
						}
					}

					transformChildren(node);
				}
			};

			transformChildren(tree);
		};
	};
}

function isHastElement(node: unknown): node is HastElement {
	return Boolean(node && typeof node === "object" && (node as { type?: unknown }).type === "element");
}

function cloneHastNode<T extends HastElementContent>(node: T): T {
	if (node.type === "element") {
		return {
			...node,
			properties: { ...(node.properties ?? {}) },
			children: node.children.map(child => cloneHastNode(child)),
		};
	}
	return { ...node };
}

function findCodeElement(figure: HastElement): { pre: HastElement; code: HastElement } | null {
	const pre = figure.children.find(
		(child): child is HastElement => isHastElement(child) && child.tagName === "pre",
	);
	if (!pre)
		return null;
	const code = pre.children.find(
		(child): child is HastElement => isHastElement(child) && child.tagName === "code",
	);
	if (!code)
		return null;
	return { pre, code };
}

function buildHeaderElement(
	plan: SerializedReferenceRenderPlan,
	options: CodeStylerQuartzOptions,
	tagName: "summary" | "figcaption",
): HastElement | null {
	if (!options.showHeader)
		return null;

	const effectiveTitle = plan.title || (plan.foldEnabled ? plan.foldPlaceholder : "");
	const headerRequired = plan.foldEnabled || effectiveTitle !== "";
	const showLanguageTag =
		plan.displayLanguage !== "" &&
		(options.showLanguageTag === "always" ||
			(headerRequired && options.showLanguageTag === "if_header_shown"));

	if (!headerRequired && !showLanguageTag)
		return null;

	const headerChildren: Array<HastElementContent> = [];

	if (showLanguageTag) {
		headerChildren.push({
			type: "element",
			tagName: "span",
			properties: { className: ["code-styler-header-lang"] },
			children: [{ type: "text", value: plan.displayLanguage }],
		});
	}

	if (effectiveTitle) {
		const titleChild: HastElementContent = plan.linkHref
			? {
				type: "element",
				tagName: "a",
				properties: {
					href: plan.linkHref,
					className: [plan.linkExternal ? "external" : "internal"],
					...(plan.linkExternal ? { target: "_blank", rel: "noopener noreferrer" } : {}),
				},
				children: [{ type: "text", value: effectiveTitle }],
			}
			: { type: "text", value: effectiveTitle };

		headerChildren.push({
			type: "element",
			tagName: "span",
			properties: {
				className: ["code-styler-header-title"],
				title: plan.titleTooltip || effectiveTitle,
			},
			children: [titleChild],
		});
	}

	if (tagName === "summary") {
		headerChildren.push({
			type: "element",
			tagName: "span",
			properties: {
				className: ["code-styler-header-chevron"],
				ariaHidden: "true",
			},
			children: [],
		});
	}

	return {
		type: "element",
		tagName,
		properties: {
			className: ["code-styler-header"],
			"data-code-styler-header": "",
		},
		children: headerChildren,
	};
}

function makeEllipsisLine(): HastElement {
	return {
		type: "element",
		tagName: "span",
		properties: {
			"data-line": "",
			"data-code-styler-ellipsis": "",
		},
		children: [{ type: "text", value: "..." }],
	};
}

function makeEmptyLine(): HastElement {
	return {
		type: "element",
		tagName: "span",
		properties: { "data-line": "" },
		children: [{ type: "text", value: " " }],
	};
}

function applyPlanToFigure(
	figure: HastElement,
	plan: SerializedReferenceRenderPlan,
	options: CodeStylerQuartzOptions,
): HastElement {
	const found = findCodeElement(figure);
	if (!found)
		return figure;

	const { pre, code } = found;
	const existingLines = code.children.filter(
		(child): child is HastElement =>
			isHastElement(child) &&
			child.tagName === "span" &&
			Object.prototype.hasOwnProperty.call(child.properties ?? {}, "data-line"),
	);

	// Fallback if syntax-highlighting did not run and code contains raw text
	const rawText = existingLines.length === 0
		? code.children
			.map(child => (child.type === "text" ? child.value : ""))
			.join("")
			.replace(/\n$/, "")
		: "";
	const lineNodes: Array<HastElement> = existingLines.length > 0
		? existingLines
		: rawText.split("\n").map(lineText => ({
			type: "element",
			tagName: "span",
			properties: { "data-line": "" },
			children: [{ type: "text", value: lineText || " " }],
		}));

	const renderedChildren: Array<HastElementContent> = [];
	let maxLineNumber = 1;

	for (const row of plan.rows) {
		if (row.kind === "ellipsis") {
			renderedChildren.push(makeEllipsisLine());
			renderedChildren.push({ type: "text", value: "\n" });
			continue;
		}
		const sourceIdx = (row.sourceLineNumber ?? 1) - 1;
		const baseNode = lineNodes[sourceIdx] ? cloneHastNode(lineNodes[sourceIdx]) : makeEmptyLine();

		const displayNum = row.displayLineNumber ?? row.sourceLineNumber ?? 1;
		if (displayNum > maxLineNumber)
			maxLineNumber = displayNum;

		const props = { ...(baseNode.properties ?? {}) };
		props["data-line"] = "";
		if (plan.showLineNumbers)
			props["data-line-number"] = String(displayNum);
		if (row.defaultHighlight)
			props["data-highlighted-line"] = "";
		if (row.alternativeHighlights && row.alternativeHighlights.length > 0) {
			for (const alt of row.alternativeHighlights)
				props[`data-code-styler-hl-${alt}`] = "";
		}
		baseNode.properties = props;
		renderedChildren.push(baseNode);
		renderedChildren.push({ type: "text", value: "\n" });
	}

	if (renderedChildren.length > 0)
		renderedChildren.pop(); // drop trailing newline separator

	code.children = renderedChildren;
	code.properties = {
		...(code.properties ?? {}),
		"data-clipboard": JSON.stringify(plan.copyText),
		"data-code-styler-code": "",
	};

	if (plan.showLineNumbers) {
		code.properties["data-line-numbers"] = "";
		code.properties["data-line-numbers-max-digits"] = String(String(maxLineNumber).length);
		delete code.properties["data-code-styler-no-line-numbers"];
	} else {
		delete code.properties["data-line-numbers"];
		delete code.properties["data-line-numbers-max-digits"];
		code.properties["data-code-styler-no-line-numbers"] = "";
	}

	pre.properties = {
		...(pre.properties ?? {}),
		"data-code-styler-wrap": plan.wrapMode,
	};

	figure.properties = {
		...(figure.properties ?? {}),
		"data-code-styler-reference": "",
	};

	const summaryHeader = buildHeaderElement(plan, options, "summary");
	if (summaryHeader) {
		const details: HastElement = {
			type: "element",
			tagName: "details",
			properties: {
				className: ["code-styler-details"],
				...(plan.foldEnabled ? {} : { open: true }),
			},
			children: [summaryHeader, pre],
		};
		figure.children = [details];
	} else {
		figure.children = [pre];
	}

	return figure;
}

export function createRehypeReferencePlugin(options: CodeStylerQuartzOptions) {
	return () => {
		return (tree: HastRootNode, file: QuartzVFile) => {
			const plans = file.data.codeStylerReferences;
			if (!plans || Object.keys(plans).length === 0)
				return;

			const visitContainer = (parent: HastRootNode | HastElement) => {
				if (!Array.isArray(parent.children))
					return;

				for (let index = 0; index < parent.children.length; index++) {
					const child = parent.children[index];
					if (!isHastElement(child))
						continue;

					const refId = child.properties?.[REF_WRAPPER_ATTR];
					if (typeof refId === "string" && plans[refId]) {
						const plan = plans[refId];
						const innerFigure = child.children.find(
							(el): el is HastElement =>
								isHastElement(el) && (el.tagName === "figure" || el.tagName === "pre"),
						);

						if (innerFigure) {
							const figure: HastElement = innerFigure.tagName === "figure"
								? innerFigure
								: {
									type: "element",
									tagName: "figure",
									properties: { "data-rehype-pretty-code-figure": "" },
									children: [innerFigure],
								};
							parent.children[index] = applyPlanToFigure(figure, plan, options);
						}
						continue;
					}

					visitContainer(child);
				}
			};

			visitContainer(tree);
		};
	};
}
