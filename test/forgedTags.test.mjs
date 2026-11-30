// Tests for repairing model-written <img> tags.
//
//   node --test test/forgedTags.test.mjs
//
// Models sometimes imitate the image HTML they saw in history instead of
// writing a [[IMG: ... ]] marker.  Real ComfyInject tags always carry a
// numeric seed; a tag carrying RANDOM / LOCK / nothing is forged and must be
// turned back into a marker so the normal generation pipeline can run.

import test from "node:test";
import assert from "node:assert/strict";

import { hasForgedImageTag, repairForgedImageTags } from "../src/forgedTags.js";
import { parseImageMarkers } from "../src/parse.js";

const REAL_TAG = `<img class="comfyinject-image" src="http://192.168.1.2:8188/view?filename=ComfyInject_1_.png&type=output" data-prompt="safe, 1girl, white hair" data-seed="1234567890" />`;
const FORGED_TAG = `<img class="comfyinject-image" src="http://192.168.1.2:8188/view?filename=ComfyInject_11202_.png&type=output" data-prompt="safe, 2girls, &quot;paired&quot; dresses" data-seed="RANDOM" />`;

test("a real tag with a numeric seed is left untouched", () => {
    assert.equal(hasForgedImageTag(REAL_TAG), false);
    assert.equal(repairForgedImageTags(REAL_TAG), REAL_TAG);
});

test("a forged tag is rewritten into an IMG marker", () => {
    assert.equal(hasForgedImageTag(`before ${FORGED_TAG} after`), true);
    assert.equal(
        repairForgedImageTags(`before ${FORGED_TAG} after`),
        `before [[IMG: safe, 2girls, "paired" dresses | RANDOM ]] after`,
    );
});

test("a forged tag without a seed defaults to RANDOM", () => {
    const tag = `<img class="comfyinject-image" src="x" data-prompt="safe, 1girl" />`;

    assert.equal(repairForgedImageTags(tag), "[[IMG: safe, 1girl | RANDOM ]]");
});

test("a forged tag without a prompt is left alone", () => {
    const tag = `<img class="comfyinject-image" src="x" data-seed="LOCK" />`;

    // Nothing to generate from, so it is not something the scanner needs to revisit.
    assert.equal(hasForgedImageTag(tag), false);
    assert.equal(repairForgedImageTags(tag), tag);
});

test("repaired tags parse through the normal marker pipeline", () => {
    const repaired = repairForgedImageTags(`text ${FORGED_TAG} tail`);
    const parsed = parseImageMarkers(repaired, 0);

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].status, "parsed");
    assert.equal(parsed[0].prompt, 'safe, 2girls, "paired" dresses');
    assert.equal(parsed[0].ar, "SQUARE");
    assert.equal(parsed[0].shot, "MEDIUM");
});
