// Repairs model-written <img> tags.
//
// Models sometimes imitate the image HTML they saw in history (or in an
// unmasked prompt path) instead of writing a [[IMG: ... ]] marker.  Those tags
// carry the marker's SEED token (RANDOM / LOCK) or no seed at all, and point
// at a file that was never generated — the message ends up with broken images
// and no ComfyUI jobs.
//
// Real ComfyInject tags always carry the numeric seed ComfyUI used.  Rewriting
// forged tags back into markers lets the normal pipeline generate them.
//
// Pure module: no SillyTavern imports, so the node test suite can run it.

const IMG_TAG_REGEX = /<img\b[^>]*class=(?:"comfyinject-image"|'comfyinject-image')[^>]*>/gi;
const DATA_PROMPT_REGEX = /data-prompt=(?:"([^"]*)"|'([^']*)')/;
const DATA_SEED_REGEX = /data-seed=(?:"([^"]*)"|'([^']*)')/;
const NUMERIC_SEED_REGEX = /^\d+$/;

/**
 * Returns the numeric seed a tag carries, or null when it has none.
 * @param {string} tag
 * @returns {string | null}
 */
function getNumericSeed(tag) {
    const match = tag.match(DATA_SEED_REGEX);
    const seed = (match?.[1] ?? match?.[2] ?? "").trim();
    return NUMERIC_SEED_REGEX.test(seed) ? seed : null;
}

/**
 * Returns true when the tag was not produced by ComfyInject.
 * A real tag always has a numeric data-seed; RANDOM / LOCK / missing means the
 * model copied the marker's SEED token into an HTML tag of its own.
 * @param {string} tag
 * @returns {boolean}
 */
export function isForgedComfyInjectTag(tag) {
    return getNumericSeed(tag) === null;
}

/**
 * Returns true if the text contains at least one tag the repair would rewrite
 * (forged and carrying a prompt).
 * @param {string} text
 * @returns {boolean}
 */
export function hasForgedImageTag(text) {
    for (const match of String(text ?? "").matchAll(IMG_TAG_REGEX)) {
        if (!isForgedComfyInjectTag(match[0])) continue;

        const promptMatch = match[0].match(DATA_PROMPT_REGEX);
        const prompt = (promptMatch?.[1] ?? promptMatch?.[2] ?? "").trim();
        if (prompt) return true;
    }

    return false;
}

/**
 * Rewrites forged <img> tags into [[IMG: PROMPT | SEED ]] markers.
 *
 * Tags with an empty/missing prompt cannot become markers and are left alone.
 * A missing or unrecognised seed becomes RANDOM; AR and SHOT fall back to the
 * parser defaults because the fabricated tag carries no framing information.
 *
 * @param {string} text
 * @returns {string}
 */
export function repairForgedImageTags(text) {
    return String(text ?? "").replace(IMG_TAG_REGEX, (tag) => {
        if (!isForgedComfyInjectTag(tag)) return tag;

        const promptMatch = tag.match(DATA_PROMPT_REGEX);
        const prompt = (promptMatch?.[1] ?? promptMatch?.[2] ?? "")
            .replace(/&quot;/g, '"')
            .trim();
        if (!prompt) return tag;

        const seedMatch = tag.match(DATA_SEED_REGEX);
        const rawSeed = (seedMatch?.[1] ?? seedMatch?.[2] ?? "").trim();
        const seedToken = rawSeed === "RANDOM" || rawSeed === "LOCK" || NUMERIC_SEED_REGEX.test(rawSeed)
            ? rawSeed
            : "RANDOM";

        return `[[IMG: ${prompt} | ${seedToken} ]]`;
    });
}
