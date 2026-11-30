// Regression tests for marker scanning.
//
//   node --test test/parseMarkers.test.mjs
//
// Reasoning text often quotes the opening half of the marker syntax
// ("write `[[IMG:` ...") without a closing "]]" — the naive non-greedy regex
// then swallows the next real marker together with the quote.  The scanner
// must abandon an unterminated opening and resume at the next one.

import test from "node:test";
import assert from "node:assert/strict";

import { findImageMarkers, hasImageMarker, parseImageMarkers } from "../src/parse.js";
import { buildIgnoredPairs, computeIgnoredRanges } from "../src/markerIgnore.js";

const BODY_MARKER = "[[IMG: safe, 1girl, A medium shot framing one girl | PORTRAIT | MEDIUM | RANDOM ]]";

// Shaped like the real message: a thinking block quotes "[[IMG:" without a
// closing "]]", then the reply body holds the first real marker.
const MESSAGE =
    "<think_nya>\n" +
    "格式提示：写在 `[[IMG:` 和第一个 `|` 之间，别忘了 AR、SHOT、SEED。\n" +
    "新角色用 `RANDOM`，已出场角色注意 SEED 规则。\n" +
    "</think_nya><!--</think>-->\n" +
    "<game>\n\n清晨的光斑在白墙上晃动。\n\n" +
    BODY_MARKER +
    "\n\n“再不起来就要迟到了哦。”\n</game>";

test("an unterminated [[IMG: quote does not swallow the next real marker", () => {
    const markers = findImageMarkers(MESSAGE);

    assert.equal(markers.length, 1);
    assert.equal(markers[0].raw, BODY_MARKER);
});

test("parseImageMarkers parses the body marker after an unterminated quote", () => {
    const parsed = parseImageMarkers(MESSAGE, 0);

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].status, "parsed");
    assert.equal(parsed[0].rawMarker, BODY_MARKER);
    assert.equal(parsed[0].prompt, "safe, 1girl, A medium shot framing one girl");
    assert.equal(parsed[0].ar, "PORTRAIT");
    assert.equal(parsed[0].shot, "MEDIUM");
});

test("the reasoning filter drops the quote but keeps the body marker", () => {
    const ranges = computeIgnoredRanges(MESSAGE, buildIgnoredPairs({ tags: ["think_nya"] }));
    const parsed = parseImageMarkers(MESSAGE, 0, { ignoredRanges: ranges });

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].rawMarker, BODY_MARKER);
    assert.equal(hasImageMarker(MESSAGE, ranges), true);
});

test("adjacent complete markers are still found in order", () => {
    const a = "[[IMG: one | SQUARE | MEDIUM | RANDOM ]]";
    const b = "[[IMG: two | SQUARE | MEDIUM | RANDOM ]]";

    const markers = findImageMarkers(`x ${a} y ${b} z`);

    assert.deepEqual(markers.map((m) => m.raw), [a, b]);
});

test("an unterminated marker at the end of the text yields no marker", () => {
    assert.deepEqual(findImageMarkers("text [[IMG: never closed"), []);
});
