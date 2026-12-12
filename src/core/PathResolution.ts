export const LOCAL_PREFIX = "@/";

export function normalizeVaultPath(rawPath: string): string {
	const segments = rawPath.replace(/\\/g, "/").split("/");
	const normalized: Array<string> = [];
	for (const segment of segments) {
		if (!segment || segment === ".")
			continue;
		if (segment === "..") {
			if (normalized.length === 0)
				throw Error("Path references outside vault, too many \"../\"s used");
			normalized.pop();
			continue;
		}
		normalized.push(segment);
	}
	return normalized.join("/");
}

export function resolveLocalReferencePath(filePath: string, sourcePath: string): string {
	const trimmed = filePath.trim().replace(/\\/g, "/");
	if (trimmed.startsWith(LOCAL_PREFIX))
		return normalizeVaultPath(trimmed.substring(LOCAL_PREFIX.length));
	if (trimmed.startsWith("./") || /^[^<:"/\\>?|*]/.test(trimmed)) {
		if (!sourcePath && sourcePath !== "")
			throw Error("Cannot resolve relative path because the source path is missing");
		return resolveRelativeVaultPath(trimmed, sourcePath.trim().replace(/\\/g, "/"));
	}
	if (trimmed.startsWith("/"))
		throw Error(`Path should not start with "/", use "${LOCAL_PREFIX}" to reference a path relative to the vault root folder`);
	throw Error("Cannot resolve path");
}

export function resolveRelativeVaultPath(filePath: string, sourcePath: string): string {
	if (filePath.startsWith("./"))
		filePath = filePath.substring(2);
	const vaultDirs = sourcePath ? sourcePath.split("/") : [];
	vaultDirs.pop();
	while (filePath.startsWith("../")) {
		if (vaultDirs.pop() !== undefined)
			filePath = filePath.substring(3);
		else
			throw Error("Path references outside vault, too many \"../\"s used");
	}
	return normalizeVaultPath([...vaultDirs, filePath].join("/"));
}
