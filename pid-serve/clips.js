// Stores animated GIFs, and turns them into something that can be shown on LEDs that are only on or off

const fs = require('fs');
const path = require('path');
const _ = require('lodash');
const sharp = require('sharp');

const CLIPS_DIR = path.join(__dirname, 'clips');    // Not in git
const SETTINGS_FILE = path.join(CLIPS_DIR, 'settings.json');
const WIDTH = 120;
const HEIGHT = 14;
const MAX_PIXELS = 600e6;   // Of all frames together, so that a huge GIF can't use up the Pi's memory
const MIN_DELAY_MS = 20;
const DEFAULT_DELAY_MS = 100;   // For GIFs that don't say, the same as web browsers

const DEFAULT_SETTINGS = {
    fit: "fill",        // "fill": full width, cropped. "stretch": all of the picture, stretched. "whole": all of it, small
    position: 50,       // Which part to show if it's cropped: 0 is the top, 100 is the bottom
    shading: "dots",    // "dots": shades of grey as patterns of dots. "solid": just on or off
    brightness: 0       // -100 to 100
};

// Spreads the dots of each shade of grey evenly. Unlike other ways of doing it, still parts of the picture don't flicker
const DOT_PATTERN = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
].map(row => row.map(value => (value + 0.5) * 16));

class ClipError extends Error { }   // Something that the user can fix

function listClips() {
    if (!fs.existsSync(CLIPS_DIR)) {
        return [];
    }
    return fs.readdirSync(CLIPS_DIR)
        .filter(name => /^[^.].*\.gif$/i.test(name))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

// Only ever use names that are in the folder, so that nothing outside it can be read or deleted
function getClipPath(name) {
    if (!listClips().includes(name)) {
        throw new ClipError("Clip not found");
    }
    return path.join(CLIPS_DIR, name);
}

function cleanSettings(settings) {
    const number = (value, min, max, fallback) => Number.isFinite(Number(value ?? NaN)) ? _.clamp(Number(value), min, max) : fallback;
    return {
        fit: ["fill", "stretch", "whole"].includes(settings?.fit) ? settings.fit : DEFAULT_SETTINGS.fit,
        position: number(settings?.position, 0, 100, DEFAULT_SETTINGS.position),
        shading: ["dots", "solid"].includes(settings?.shading) ? settings.shading : DEFAULT_SETTINGS.shading,
        brightness: number(settings?.brightness, -100, 100, DEFAULT_SETTINGS.brightness)
    };
}

function loadAllSettings() {
    try {
        return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
    } catch (e) {
        if (e.code !== 'ENOENT') {
            console.error(`pid-serve: Ignoring clip settings: ${e.message}`);
        }
        return {};
    }
}

function saveAllSettings(all) {
    fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
    fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

const getSettings = name => cleanSettings(loadAllSettings()[name]);

function setSettings(name, settings) {
    getClipPath(name);
    saveAllSettings({ ...loadAllSettings(), [name]: cleanSettings(settings) });
}

async function addClip(name, data) {
    const clean = path.basename(String(name)).replace(/[^\w\s'&!(),.-]/g, "_").replace(/^\.+/, "").trim();
    if (!/^.+\.gif$/i.test(clean) || !Buffer.isBuffer(data)) {
        throw new ClipError("Only GIF files can be added");
    }
    if (listClips().some(existing => existing.toLowerCase() === clean.toLowerCase())) {
        throw new ClipError(`There's already a clip called ${clean}`);
    }
    let format;
    try {
        ({ format } = await sharp(data, { animated: true, limitInputPixels: MAX_PIXELS }).metadata());
    } catch (e) {
        throw new ClipError(/pixel limit/i.test(e.message) ? "This GIF is too big. Try a smaller or shorter one" : "This file isn't a GIF that can be read");
    }
    if (format !== "gif") {
        throw new ClipError("Only GIF files can be added");
    }

    fs.mkdirSync(CLIPS_DIR, { recursive: true });
    const file = path.join(CLIPS_DIR, clean);
    await fs.promises.writeFile(file + '.tmp', data);
    await fs.promises.rename(file + '.tmp', file);
    return clean;
}

function deleteClip(name) {
    fs.unlinkSync(getClipPath(name));
    saveAllSettings(_.omit(loadAllSettings(), [name]));
}

// Shrink every frame to the width of the sign, in shades of grey. With "fill" they can be taller than the sign,
// and are cropped later. Returns one byte per pixel, frame after frame
async function shrink(file, fit) {
    // Read it here, as sharp keeps files open and can remember an old version of them
    const gif = await fs.promises.readFile(file);
    const input = () => sharp(gif, { animated: true, limitInputPixels: MAX_PIXELS });
    const metadata = await input().metadata();
    const pages = metadata.pages || 1;
    const sourceHeight = metadata.pageHeight || metadata.height;

    const height = fit === "fill" ? Math.max(HEIGHT, Math.round(sourceHeight * WIDTH / metadata.width)) : HEIGHT;

    const { data, info } = await input()
        .flatten({ background: '#000' })
        .resize(WIDTH, height, { fit: fit === "whole" ? 'contain' : 'fill', background: '#000' })
        .toColourspace('b-w')
        .raw()
        .toBuffer({ resolveWithObject: true });

    // Only the first channel is needed, as they're all the same
    const grey = info.channels === 1 ? data : Buffer.from(data.filter((value, i) => i % info.channels === 0));
    const delays = _.times(pages, page => {
        const delay = metadata.delay?.[page] ?? DEFAULT_DELAY_MS;
        return delay < MIN_DELAY_MS ? DEFAULT_DELAY_MS : delay;
    });
    return { grey, height, delays };
}

// The part of each frame that fits on the sign
function crop({ grey, height, delays }, position) {
    const top = Math.round((height - HEIGHT) * position / 100);
    return Buffer.concat(delays.map((delay, frame) => {
        const start = (frame * height + top) * WIDTH;
        return grey.subarray(start, start + HEIGHT * WIDTH);
    }));
}

// Turn shades of grey into on or off. Works out the contrast from the whole clip, as doing each frame would make it flicker
function toDots(grey, { shading, brightness }) {
    const counts = new Array(256).fill(0);
    grey.forEach(value => counts[value]++);
    const percentile = fraction => {
        let total = 0;
        return counts.findIndex(count => (total += count) >= grey.length * fraction);
    };
    let black = percentile(0.02);
    let white = percentile(0.98);
    if (white - black < 32) {
        // Nearly all one shade, so there's no contrast to bring out
        black = 0;
        white = 255;
    }

    const dots = Buffer.alloc(grey.length / 8);
    grey.forEach((value, i) => {
        const x = i % WIDTH;
        const y = Math.floor(i / WIDTH) % HEIGHT;
        const level = (value - black) / (white - black) * 255 + brightness * 1.28;
        const threshold = shading === "solid" ? 128 : DOT_PATTERN[y % 4][x % 4];
        if (level > threshold) {
            dots[i >> 3] |= 0x80 >> (i & 7);
        }
    });
    return dots;
}

// Shrinking is slow, so keep the last few. Do one at a time, to not use too much memory
const CACHE_SIZE = 12;
const cache = new Map();
let queue = Promise.resolve();

function getShrunk(name, fit) {
    const file = getClipPath(name);
    const key = JSON.stringify([name, fs.statSync(file).mtimeMs, fit]);
    let result = cache.get(key);
    if (!result) {
        result = queue.then(() => shrink(file, fit));
        queue = result.catch(() => { });
        result.catch(() => cache.delete(key));
    }
    cache.delete(key);  // Put it last, so the one that hasn't been used for longest is first
    cache.set(key, result);
    if (cache.size > CACHE_SIZE) {
        cache.delete(cache.keys().next().value);
    }
    return result;
}

// The clip as frames of on/off pixels, 8 to a byte, in base64. Pass settings to try them without saving
async function getFrames(name, settings) {
    const used = settings ? cleanSettings(settings) : getSettings(name);
    const shrunk = await getShrunk(name, used.fit);
    return { width: WIDTH, height: HEIGHT, delays: shrunk.delays, dots: toDots(crop(shrunk, used.position), used).toString('base64') };
}

module.exports = { ClipError, listClips, getSettings, setSettings, addClip, deleteClip, getFrames };
