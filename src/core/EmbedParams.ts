import { LANGUAGE_NAMES } from "../Settings";
import {
	CoreCodeblockParameters,
	applyCodeblockParametersCore,
	createCodeblockParameters,
	splitCodeblockParameters,
} from "./CodeblockParams";
import { ReferenceLine, parseReferenceLines } from "./ReferenceParams";

export const NATIVE_EMBED_EXTENSIONS = new Set([
	"md",
	"markdown",
	"mdown",
	"mkd",
	"mkdn",
	"mdwn",
	"rmd",
	"qmd",
	"svg",
	"canvas",
	"base",
]);

export const PLAIN_EMBED_EXTENSIONS = new Set([
	"txt",
	"text",
	"log",
	"csv",
	"tsv",
]);

const NON_CODE_EMBED_EXTENSIONS = new Set([
	"png",
	"jpg",
	"jpeg",
	"gif",
	"webp",
	"bmp",
	"ico",
	"avif",
	"tiff",
	"tif",
	"pdf",
	"mp3",
	"wav",
	"ogg",
	"m4a",
	"flac",
	"aac",
	"mp4",
	"webm",
	"mov",
	"mkv",
	"avi",
	"zip",
	"tar",
	"gz",
	"bz2",
	"xz",
	"7z",
	"rar",
	"woff",
	"woff2",
	"ttf",
	"otf",
	"eot",
	"exe",
	"dll",
	"so",
	"dylib",
	"bin",
	"wasm",
	"pyc",
	"class",
	"jar",
	"db",
	"sqlite",
	"sqlite3",
	"doc",
	"docx",
	"xls",
	"xlsx",
	"ppt",
	"pptx",
]);

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
	h: "c",
	hh: "cpp",
	hpp: "cpp",
	hxx: "cpp",
	cc: "cpp",
	cxx: "cpp",
	rs: "rust",
	mjs: "js",
	cjs: "js",
	mts: "ts",
	cts: "ts",
	jsonc: "jsonc",
	json5: "json5",
	kt: "kotlin",
	kts: "kotlin",
	ex: "elixir",
	exs: "elixir",
	erl: "erlang",
	hrl: "erlang",
	hs: "haskell",
	ml: "ocaml",
	mli: "ocaml",
	rb: "ruby",
	pl: "perl",
	pm: "perl",
	ps1: "powershell",
	psm1: "powershell",
	bat: "batch",
	cmd: "batch",
	zsh: "bash",
	fish: "fish",
	service: "service",
	socket: "socket",
	timer: "timer",
	mount: "mount",
	target: "target",
	conf: "conf",
	cfg: "cfg",
	env: "ini",
	tf: "hcl",
	tfvars: "hcl",
	hcl: "hcl",
	vue: "vue",
	svelte: "svelte",
	astro: "astro",
	proto: "protobuf",
	zig: "zig",
	sol: "solidity",
	prisma: "prisma",
	jq: "jq",
	awk: "awk",
	dts: "dts",
	dtsi: "dts",
	ld: "c",
};

export interface CodeEmbedTarget {
	path: string;
	alias: string;
}

export function codeEmbedTarget(value: string): CodeEmbedTarget | undefined {
	const pipe = value.indexOf("|");
	const targetPath = (pipe < 0 ? value : value.slice(0, pipe)).trim().normalize("NFC");
	if (!targetPath || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(targetPath) || targetPath.includes("#"))
		return;
	return { path: targetPath, alias: pipe < 0 ? "" : value.slice(pipe + 1).trim() };
}

export function resolveCodeEmbedLanguageByExtension(filePath: string): string | undefined {
	const base = filePath.split(/[\\/]/).pop() ?? filePath;
	const dot = base.lastIndexOf(".");
	if (dot <= 0 || dot === base.length - 1)
		return undefined;
	const extension = base.slice(dot + 1).toLowerCase();
	if (NATIVE_EMBED_EXTENSIONS.has(extension) || NON_CODE_EMBED_EXTENSIONS.has(extension))
		return undefined;
	if (PLAIN_EMBED_EXTENSIONS.has(extension))
		return "text";
	if (extension === "reference")
		return undefined;
	if (extension in EXTENSION_LANGUAGE_MAP)
		return EXTENSION_LANGUAGE_MAP[extension];
	if (extension in LANGUAGE_NAMES)
		return extension;
	return undefined;
}

export function parseCodeEmbedOptionsCore<TExternal = unknown>(
	alias: string,
	language: string,
	alternativeHighlightNames: ReadonlySet<string> = new Set(),
): { parameters: CoreCodeblockParameters<TExternal>; lines?: Array<ReferenceLine> } {
	const parameters = createCodeblockParameters<TExternal>();
	parameters.language = language;
	const tokens = splitCodeblockParameters(alias);
	const first = tokens[0] ?? "";
	const isParameter =
		/^(?:[@#]|(?:title|ref|reference|ln)[:=]|fold(?:[:=]|$)|unwrap(?:[:=]|$)|wrap$|ignore$)/.test(first) ||
		(/^(\w+)[:=]/.test(first) &&
			(first.split(/[:=]/)[0] === "hl" || alternativeHighlightNames.has(first.split(/[:=]/)[0])));

	if (!isParameter) {
		parameters.title = alias;
		return { parameters };
	}

	let lines: Array<ReferenceLine> | undefined;
	for (const token of tokens) {
		if (token.startsWith("@") || token.startsWith("#")) {
			let value = token.slice(1);
			if (/^(["']).*\1$/.test(value))
				value = value.slice(1, -1);
			const selection = parseReferenceLines(value);
			if (token[0] === "@")
				lines = selection;
			else
				applyCodeblockParametersCore("hl:" + value.replace(/\s+/g, ""), parameters, alternativeHighlightNames);
		} else {
			applyCodeblockParametersCore(token, parameters, alternativeHighlightNames);
		}
	}
	return { parameters, lines };
}
