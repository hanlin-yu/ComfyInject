// Pure helpers for keeping [[IMG: ...]] markers that appear inside a model's
// reasoning / chain-of-thought block from being parsed and generated.
//
// Presets often wrap their planning in tags (Meowssiah uses <think_nya> and
// <report_nya>).  That planning stays in message.mes and in the streamed text,
// so ComfyInject would otherwise treat an example marker in it as a real
// request.  This module finds the ignored regions; parse.js filters matches by
// offset and dom.js uses the same ranges before replacing placeholders.
//
// Nothing here imports SillyTavern, so the node test suite can exercise it.

/**
 * Escapes a string so it can be embedded in a RegExp literally.
 * @param {string} value
 * @returns {string}
 */
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Turns the comma/newline-separated settings value into clean tag names.
 *
 * Accepts names with or without angle brackets and the optional trailing "~"
 * some presets emit (<think_nya~>).  Duplicates are dropped in order.
 * @param {string} value - e.g. "think_nya, <report_nya>\nthink"
 * @returns {string[]}
 */
export function parseIgnoredTagList(value) {
    const seen = new Set();
    const tags = [];

    for (const raw of String(value ?? "").split(/[\n,]/)) {
        const tag = raw
            .trim()
            .replace(/^<\/?/, "")
            .replace(/\/?>$/, "")
            .replace(/~$/, "")
            .trim();

        if (!tag || seen.has(tag)) continue;

        seen.add(tag);
        tags.push(tag);
    }

    return tags;
}

/**
 * Builds the list of regions to ignore.
 *
 * Tag pairs are matched case-insensitively, tolerate attributes and the "~"
 * variant.  Extra pairs are matched as literal strings — ST's reasoning
 * prefix/suffix is not necessarily a plain tag (it can carry a trailing \n or
 * macros-resolved text), so it must not go through the tag regex.
 *
 * @param {{
 *   tags?: string[],
 *   extraPairs?: Array<{ start: string, end: string }>
 * }} options
 * @returns {Array<
 *   { type: "tag", tag: string } |
 *   { type: "literal", start: string, end: string }
 * >}
 */
export function buildIgnoredPairs({ tags = [], extraPairs = [] } = {}) {
    const pairs = [];

    for (const rawTag of tags) {
        const tag = String(rawTag ?? "").trim();
        if (tag) pairs.push({ type: "tag", tag });
    }

    for (const pair of extraPairs) {
        const start = pair?.start;
        const end = pair?.end;
        if (typeof start === "string" && start && typeof end === "string" && end) {
            pairs.push({ type: "literal", start, end });
        }
    }

    return pairs;
}

/**
 * Finds every text range covered by an ignored pair.
 *
 * Ranges include the delimiter tags.  An opening tag without a matching close
 * (which is the normal state while a thinking block is still streaming) ignores
 * everything from the opening tag to the end of the text; this is what keeps
 * the live scanner from starting jobs on CoT markers before the body arrives.
 *
 * @param {string} text
 * @param {ReturnType<typeof buildIgnoredPairs>} pairs
 * @returns {Array<{ start: number, end: number }>}
 */
export function computeIgnoredRanges(text, pairs) {
    if (!text || !Array.isArray(pairs) || pairs.length === 0) return [];

    const compiled = pairs.map((pair) => pair.type === "literal"
        ? pair
        : {
            ...pair,
            open: new RegExp(`<${escapeRegExp(pair.tag)}~?(?:\\s[^>]*)?>`, "gi"),
            close: new RegExp(`</${escapeRegExp(pair.tag)}~?\\s*>`, "gi"),
        });

    const ranges = [];
    let cursor = 0;

    while (cursor < text.length) {
        let next = null;

        for (const pair of compiled) {
            let index = -1;
            let openLength = 0;

            if (pair.type === "literal") {
                index = text.indexOf(pair.start, cursor);
                openLength = pair.start.length;
            } else {
                pair.open.lastIndex = cursor;
                const match = pair.open.exec(text);
                if (!match) continue;
                index = match.index;
                openLength = match[0].length;
            }

            if (index !== -1 && (!next || index < next.index)) {
                next = { index, openLength, pair };
            }
        }

        if (!next) break;

        const contentStart = next.index + next.openLength;
        let end;

        if (next.pair.type === "literal") {
            const closeIndex = text.indexOf(next.pair.end, contentStart);
            end = closeIndex === -1 ? text.length : closeIndex + next.pair.end.length;
        } else {
            next.pair.close.lastIndex = contentStart;
            const match = next.pair.close.exec(text);
            end = match ? match.index + match[0].length : text.length;
        }

        ranges.push({ start: next.index, end });

        // Guard against a zero-length match wedging the loop.
        cursor = end > next.index ? end : next.index + 1;
    }

    return ranges;
}

/**
 * Returns true when the offset falls inside one of the ignored ranges.
 * @param {Array<{ start: number, end: number }>} ranges
 * @param {number} offset
 * @returns {boolean}
 */
export function isOffsetIgnored(ranges, offset) {
    return ranges.some((range) => offset >= range.start && offset < range.end);
}

/**
 * Counts raw marker strings so DOM text can be matched back to the markers
 * parseImageMarkers() accepted.  The rendered message may still contain
 * ignored markers (folded panels, reasoning blocks), and only accepted ones
 * may get a placeholder index.
 * @param {string[]} rawMarkers
 * @returns {Map<string, number>}
 */
export function buildRawMarkerMultiset(rawMarkers = []) {
    const multiset = new Map();

    for (const raw of rawMarkers) {
        if (typeof raw !== "string" || !raw) continue;
        multiset.set(raw, (multiset.get(raw) || 0) + 1);
    }

    return multiset;
}

/**
 * Claims one occurrence of a raw marker string from the multiset.
 * @param {Map<string, number>} multiset
 * @param {string} text
 * @returns {boolean} True when an occurrence was available and consumed
 */
export function consumeRawMarker(multiset, text) {
    const remaining = multiset.get(text);
    if (!remaining) return false;

    if (remaining === 1) {
        multiset.delete(text);
    } else {
        multiset.set(text, remaining - 1);
    }

    return true;
}
