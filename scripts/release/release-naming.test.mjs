import assert from "node:assert/strict";
import test from "node:test";

import {
	artifactForTarget,
	artifactName,
	artifactTarget,
	artifactUploadName,
	checksum,
	checksumName,
	parse,
	parseReleaseTag,
	prefix,
	releaseTag,
	tag,
	tagPrefix,
} from "./release-naming.mjs";

test("tag / prefix", () => {
	assert.equal(prefix("server"), "gospeak-server-v");
	assert.equal(tag("web", "1.4.0-rc.1"), "gospeak-web-v1.4.0-rc.1");
	assert.throws(() => prefix("nope"));
});

test("parse", () => {
	assert.deepEqual(parse("gospeak-desktop-v1.4.0-rc.1"), {
		component: "desktop",
		version: "1.4.0-rc.1",
	});
	assert.throws(() => parse("v1.0.0"));
});

test("rejects invalid components and semver", () => {
	assert.throws(() => tag("nope", "1.0.0"), /unknown component/);
	assert.throws(() => tag("web", "1.0"), /invalid semver/);
	assert.throws(() => parse("v1.0.0"), /unrecognized release tag/);
	assert.equal(parseReleaseTag("gospeak-web-v1.0"), null);
});

test("legacy aliases share the same implementation", () => {
	assert.equal(releaseTag("server", "1.0.0"), tag("server", "1.0.0"));
	assert.equal(tagPrefix("web"), prefix("web"));
	assert.deepEqual(parseReleaseTag("gospeak-mobile-v1.4.0-rc.1"), {
		component: "mobile",
		version: "1.4.0-rc.1",
	});
	assert.equal(
		artifactForTarget("desktop", "1.4.0-rc.1", "darwin-arm64", "dmg"),
		"gospeak-desktop-v1.4.0-rc.1-darwin-arm64.dmg",
	);
	assert.equal(
		artifactName("server", "1.3.0", "linux", "amd64", ".tar.gz"),
		"gospeak-server-v1.3.0-linux-amd64.tar.gz",
	);
	assert.equal(checksumName("server", "1.3.0"), checksum("server", "1.3.0"));
	assert.equal(
		artifactUploadName("server", "linux-amd64"),
		"gospeak-server-linux-amd64",
	);
});

test("artifact naming", () => {
	assert.equal(
		artifactTarget("server", "1.3.0", "linux-amd64", "tar.gz"),
		"gospeak-server-v1.3.0-linux-amd64.tar.gz",
	);
	assert.equal(
		checksum("mobile", "1.4.0-rc.1"),
		"SHA256SUMS-gospeak-mobile-v1.4.0-rc.1.txt",
	);
});
