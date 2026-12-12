import { parseYaml, requestUrl } from "obsidian";
import {
	LineRange,
	ReferenceLine,
	ReferenceParameters,
	parseReferenceLines,
	parseReferenceParametersWithYaml,
} from "../core/ReferenceParams";

export type { LineRange, ReferenceLine, ReferenceParameters };
export { parseReferenceLines };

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

export function parseReferenceParameters(source: string): ReferenceParameters {
	return parseReferenceParametersWithYaml(source, parseYaml);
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
