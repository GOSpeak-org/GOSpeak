#!/usr/bin/env node
// 四端发布命名规范的唯一实现（根仓发版链；子仓发版 workflow 直接复用本文件）。
//   tag      gospeak-<component>-v<version>
//   产物     gospeak-<component>-v<version>-<target>[.ext]
//   校验和   SHA256SUMS-gospeak-<component>-v<version>.txt
import { pathToFileURL } from "node:url";

export const COMPONENTS = ["server", "web", "desktop", "mobile"];

const SEMVER =
	/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function normalizeComponent(raw) {
	const value = String(raw ?? "")
		.trim()
		.toLowerCase();
	return COMPONENTS.includes(value) ? value : null;
}

function assertComponent(raw) {
	const component = normalizeComponent(raw);
	if (!component) throw new Error(`unknown component: ${raw}`);
	return component;
}

function assertVersion(raw) {
	const version = String(raw ?? "").trim();
	if (!SEMVER.test(version))
		throw new Error(`invalid semver: ${JSON.stringify(version)}`);
	return version;
}

export function prefix(component) {
	return `gospeak-${assertComponent(component)}-v`;
}

export function tag(component, version) {
	return `${prefix(component)}${assertVersion(version)}`;
}

/** 从 tag 反解 { component, version }；不是本规范的 tag 返回 null。 */
export function parseReleaseTag(releaseTag) {
	const raw = String(releaseTag ?? "").trim();
	for (const component of COMPONENTS) {
		const p = prefix(component);
		if (!raw.startsWith(p)) continue;
		const version = raw.slice(p.length);
		if (SEMVER.test(version)) return { component, version };
	}
	return null;
}

export function parse(releaseTag) {
	const parsed = parseReleaseTag(releaseTag);
	if (!parsed) throw new Error(`unrecognized release tag: ${releaseTag}`);
	return parsed;
}

export function artifactName(component, version, os, arch, ext) {
	const base = `${tag(component, version)}${os ? `-${os}` : ""}${arch ? `-${arch}` : ""}`;
	const suffix = String(ext ?? "").trim();
	return suffix === "" ? base : `${base}.${suffix.replace(/^\./, "")}`;
}

export function artifactTarget(component, version, target, ext) {
	const value = String(target ?? "").trim();
	if (value === "") throw new Error("artifact target is required");
	return artifactName(component, version, value, "", ext);
}

export function checksum(component, version) {
	return `SHA256SUMS-${tag(component, version)}.txt`;
}

export function artifactUploadName(component, target) {
	const value = String(target ?? "").trim();
	if (value === "") throw new Error("artifact target is required");
	return `gospeak-${assertComponent(component)}-${value}`;
}

// 子仓既有 release 脚本使用的命名（历史 API）；实现与上面共用同一份。
export const RELEASE_COMPONENTS = COMPONENTS;
export const releaseTag = tag;
export const tagPrefix = prefix;
export const artifactForTarget = artifactTarget;
export const checksumName = checksum;

function main() {
	const [cmd, ...rest] = process.argv.slice(2);
	if (cmd === "tag") console.log(tag(rest[0], rest[1]));
	else if (cmd === "prefix") console.log(prefix(rest[0]));
	else if (cmd === "parse") {
		const parsed = parse(rest[0]);
		console.log(`${parsed.component} ${parsed.version}`);
	} else if (cmd === "artifact")
		console.log(artifactName(rest[0], rest[1], rest[2], rest[3], rest[4]));
	else if (cmd === "artifact-target")
		console.log(artifactTarget(rest[0], rest[1], rest[2], rest[3]));
	else if (cmd === "checksum") console.log(checksum(rest[0], rest[1]));
	else if (cmd === "upload-name")
		console.log(artifactUploadName(rest[0], rest[1]));
	else {
		console.error(
			"usage: release-naming.mjs <tag|prefix|parse|artifact|artifact-target|checksum|upload-name> ...",
		);
		process.exit(1);
	}
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		main();
	} catch (error) {
		console.error(String(error.message ?? error));
		process.exit(1);
	}
}
