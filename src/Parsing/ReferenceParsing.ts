import { parseYaml, requestUrl } from "obsidian";

export interface Reference {
	code: string;
	language: string;
	path: string;
	lines?: Array<ReferenceLine>;
	copyText?: string;
	external?: {
		id: string,
		storePath: string,
		website: string,
		info: ExternalReferenceInfo;
	}
}

export type LineRange = [number, number];
export type ReferenceLine = LineRange | "...";

export interface ReferenceParameters {
	filePath: string;
	language: string;
	lines?: Array<ReferenceLine>;
}

export interface ExternalReferenceInfo {
	title: string;
	url: string;
	site: string;
	datetime: string;
	rawUrl: string;
	displayUrl?: string;
	author?: string;
	repository?: string;
	path?: string;
	fileName?: string;
	refInfo?: {
		ref: string;
		type: string;
		hash: string;
	};
}

interface PassedParameters {
	filePath?: string;
	file?: string;
	path?: string;
	link?: string;
	language?: string;
	lang?: string;
	lines?: string | number;
}

export function parseReferenceParameters(source: string): ReferenceParameters {
	source = source.replace(/^([^:]+):(.+)\n/, "$1: $2\n").replace(/(?<!")\[\[(.*?)\]\](?!")/, "\"[[$1]]\"");
	let passedParameters: PassedParameters | string | null = parseYaml(source);
	if (passedParameters as string === source || passedParameters === null)
		throw Error("YAML Parse Error");
	passedParameters = passedParameters as PassedParameters;
	const filePath = passedParameters?.filePath ?? passedParameters?.file ?? passedParameters?.path ?? passedParameters?.link;
	if (typeof filePath === "undefined")
		throw Error("No file specified");
	const referenceParameters: ReferenceParameters = {filePath: filePath, language: passedParameters?.language ?? passedParameters?.lang ?? getLanguage(filePath)};
	if (typeof passedParameters.lines !== "undefined")
		referenceParameters.lines = parseReferenceLines(String(passedParameters.lines));
	return referenceParameters;
}

export function parseReferenceLines(value: string): Array<ReferenceLine> {
	const selection = value.replace(/\s+/g, "");
	if (!selection)
		throw Error(`Invalid line range: ${value}`);
	return selection.split(/(,)/).filter(Boolean).map<ReferenceLine>(range => {
		if (range === ",")
			return "...";
		const match = /^(\d+)(?:-(\d+))?$/.exec(range);
		if (!match)
			throw Error(`Invalid line range: ${range}`);
		const start = Number(match[1]);
		const end = Number(match[2] ?? match[1]);
		if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start)
			throw Error(`Invalid line range: ${range}`);
		return [start, end];
	});
}

export async function parseExternalReference(reference: Reference): Promise<Partial<ExternalReferenceInfo>> {
	const HEADERS = { "Accept": "application/json", "Content-Type": "application/json" };
	try {
		if (reference.external?.website === "github") {
			reference.path = (reference.path.split("?")[0]).replace(/(?<=github.com\/.*\/.*\/)raw(?=\/)/,"blob");
			const info = (await requestUrl({url: reference.path, method: "GET", headers: HEADERS})).json;
			return {
				title: info.payload.blob.displayName, // title: info.title,
				rawUrl: info.payload.blob.rawBlobUrl,
				datetime: timeStamp(),
				displayUrl: reference.path,
				author: info.payload.repo.ownerLogin,
				repository: info.payload.repo.name,
				path: info.payload.path,
				fileName: info.payload.blob.displayName,
				refInfo: {
					ref: info.payload.refInfo.name,
					type: info.payload.refInfo.refType,
					hash: info.payload.refInfo.currentOid
				},
			};
		} else if (reference.external?.website === "gitlab") {
			reference.path = (reference.path.split("?")[0]).replace(/(?<=gitlab.com\/.*\/.*\/)raw(?=\/)/, "blob");
			const info = (await requestUrl({ url: reference.path, method: "GET", headers: HEADERS })).json;
			//TODO (@mayurankv) Update
			return {
				title: info.name,
				rawUrl: "https://gitlab.com" + info.raw_path,
				datetime: timeStamp(),
				displayUrl: reference.path,
				author: reference.path.match(/(?<=^https?:\/\/gitlab.com\/).*?(?=\/)/)?.[0] ?? "",
				repository: reference.path.match(/(?<=^https?:\/\/gitlab.com\/.*?\/).*?(?=\/)/)?.[0] ?? "",
				path: info.path,
				fileName: info.name,
				refInfo: {
					ref: "", //TODO (@mayurankv) Parse from url
					type: "",  //TODO (@mayurankv) Parse from url
					hash: info.last_commit_sha
				},
			};
		}  else if (reference.external?.website === "bitbucket") {
			//TODO (@mayurankv) Update
			return {
				title: "",
				rawUrl: "",
				datetime: timeStamp(),
			};
		} else if (reference.external?.website === "sourceforge") {
			//TODO (@mayurankv) Update
			return {
				title: "",
				rawUrl: "",
				datetime: timeStamp(),
			};
		} else {
			//TODO (@mayurankv) Update
			return {
				title: "",
				rawUrl: reference.path,
				datetime: timeStamp(),
			};
		}
	} catch (error) {
		throw Error(`Could not parse external URL: ${error}`);
	}
}

function getLanguage(filePath: string): string {
	if (filePath.startsWith("[[") && filePath.endsWith("]]"))
		filePath = filePath.slice(2, -2);
	return filePath.slice((filePath.lastIndexOf(".") - 1 >>> 0) + 2);
}

export function timeStamp(): string {
	const date = new Date();
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	const hour = String(date.getHours()).padStart(2, "0");
	const minute = String(date.getMinutes()).padStart(2, "0");
	// const second = String(date.getSeconds()).padStart(2, "0");

	return `${year}-${month}-${day} ${hour}:${minute}`;
}
