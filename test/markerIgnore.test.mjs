// Tests for the reasoning / chain-of-thought marker ignore helpers.
//
//   node --test test/markerIgnore.test.mjs
//
// markerIgnore.js imports nothing from SillyTavern, so it runs as-is in node.
// parse.js only touches SillyTavern inside functions, so it is importable too.

import test from "node:test";
import assert from "node:assert/strict";

import {
    buildIgnoredPairs,
    buildRawMarkerMultiset,
    computeIgnoredRanges,
    consumeRawMarker,
    isOffsetIgnored,
    parseIgnoredTagList,
} from "../src/markerIgnore.js";
import { hasImageMarker, parseImageMarkers } from "../src/parse.js";

const marker = (prompt) => `[[IMG: ${prompt} | SQUARE | MEDIUM | RANDOM ]]`;

// A message shaped like the Meowssiah preset's output: planning inside
// <think_nya>, real markers inside the <game> body.
const COT_TEXT =
    `<think_nya>I will insert a marker like ${marker("PROMPT")} here</think_nya>` +
    `<game>${marker("real prompt")}</game>`;

test("parseIgnoredTagList accepts commas, newlines, brackets and duplicates", () => {
    assert.deepEqual(
        parseIgnoredTagList("think_nya, <report_nya>\nthink\n <think_nya~> "),
        ["think_nya", "report_nya", "think"],
    );
    assert.deepEqual(parseIgnoredTagList(""), []);
    assert.deepEqual(parseIgnoredTagList(undefined), []);
});

test("computeIgnoredRanges covers a closed reasoning block", () => {
    const ranges = computeIgnoredRanges(COT_TEXT, buildIgnoredPairs({ tags: ["think_nya"] }));

    assert.equal(ranges.length, 1);
    assert.equal(isOffsetIgnored(ranges, COT_TEXT.indexOf("[[IMG: PROMPT")), true);
    assert.equal(isOffsetIgnored(ranges, COT_TEXT.indexOf("[[IMG: real prompt")), false);
});

test("an unclosed reasoning tag ignores the rest of the text", () => {
    const text = `<think_nya>planning ${marker("PROMPT")}`;
    const ranges = computeIgnoredRanges(text, buildIgnoredPairs({ tags: ["think_nya"] }));

    assert.equal(ranges.length, 1);
    assert.equal(ranges[0].end, text.length);
    assert.equal(isOffsetIgnored(ranges, text.indexOf("[[IMG")), true);
});

test("tag matching tolerates case, attributes and the tilde variant", () => {
    const openings = ["<THINK_NYA>", "<think_nya~>", '<think_nya class="plan">'];

    for (const open of openings) {
        const text = `${open}plan ${marker("PROMPT")}</think_nya>`;
        const ranges = computeIgnoredRanges(text, buildIgnoredPairs({ tags: ["think_nya"] }));

        assert.equal(isOffsetIgnored(ranges, text.indexOf("[[IMG")), true, open);
    }
});

test("literal prefix/suffix pairs ignore ST reasoning blocks", () => {
    const text = `<分析喵>\n需要一张图 ${marker("PROMPT")}\n</分析喵>\n<game>body</game>`;
    const ranges = computeIgnoredRanges(text, buildIgnoredPairs({
        extraPairs: [{ start: "<分析喵>\n", end: "</分析喵>" }],
    }));

    assert.equal(ranges.length, 1);
    assert.equal(isOffsetIgnored(ranges, text.indexOf("[[IMG")), true);
});

test("multiple reasoning blocks produce separate ranges", () => {
    const text =
        `<think_nya>${marker("one")}</think_nya>` +
        `<game>${marker("two")}</game>` +
        `<report_nya>${marker("three")}</report_nya>`;
    const ranges = computeIgnoredRanges(text, buildIgnoredPairs({ tags: ["think_nya", "report_nya"] }));

    assert.equal(ranges.length, 2);
    assert.equal(isOffsetIgnored(ranges, text.indexOf("[[IMG: one")), true);
    assert.equal(isOffsetIgnored(ranges, text.indexOf("[[IMG: two")), false);
    assert.equal(isOffsetIgnored(ranges, text.indexOf("[[IMG: three")), true);
});

test("consumeRawMarker allows one use per occurrence", () => {
    const a = marker("a");
    const b = marker("b");
    const multiset = buildRawMarkerMultiset([a, a, b]);

    assert.equal(consumeRawMarker(multiset, a), true);
    assert.equal(consumeRawMarker(multiset, a), true);
    assert.equal(consumeRawMarker(multiset, a), false);
    assert.equal(consumeRawMarker(multiset, b), true);
    assert.equal(consumeRawMarker(multiset, "unknown"), false);
});

test("parseImageMarkers skips markers inside ignored ranges", () => {
    const ignoredRanges = computeIgnoredRanges(COT_TEXT, buildIgnoredPairs({ tags: ["think_nya"] }));

    const parsed = parseImageMarkers(COT_TEXT, 0, { ignoredRanges });

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].status, "parsed");
    assert.equal(parsed[0].prompt, "real prompt");
});

test("hasImageMarker ignores markers inside ignored ranges", () => {
    const onlyIgnored = `<think_nya>${marker("PROMPT")}</think_nya>`;
    const ignoredRanges = computeIgnoredRanges(onlyIgnored, buildIgnoredPairs({ tags: ["think_nya"] }));

    assert.equal(hasImageMarker(onlyIgnored, ignoredRanges), false);
    assert.equal(hasImageMarker(onlyIgnored), true);
});
