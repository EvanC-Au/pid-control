// Works out what fits on the Smartbus PID. The real signs are wider than this one, and don't scroll

const _ = require('lodash');
const { renderPixels } = require('js-pixel-fonts');
const mptg = require('./mptg.json');

const SIGN_WIDTH = 120;
const GAP = 3;

const textWidth = text => text ? renderPixels(text, mptg)[0].length : 0;

// Always done
const TIDY = [
    [/\/.*$/, ""],                      // "Altona Station/Railway St South"
    [/ #\S+\s*$/, ""],                  // Tram stop numbers, "Acland St #139"
    [/^D\d+-/, ""],                     // Docklands tram stops, "D11-Waterfront City"
    [/ (Railway|Bus) Station\b/, " Station"],
    [/ Shopping Centre\b/, " SC"],
];

// Only done if the name doesn't fit, one at a time until it does
const SHORTEN = [
    [/ Station\b/, " Stn"],
    [/ University\b/, " Uni"],
    [/ Interchange\b/, " Int"],
    [/ Terminus\b/, " Term"],
    [/ Racecourse\b/, " Races"],
    [/ High School\b/, " HS"],
    [/ Gardens\b/, " Gdns"],
    [/ Village\b/, " Vill"],
    [/ Reserve\b/, " Res"],
    [/ Square\b/, " Sq"],
    [/ Street\b/, " St"],
    [/ Landing\b/, " Lndg"],
    [/\bWest\b/, "W"],
    [/\bEast\b/, "E"],
    [/^Upper /, "Upr "],
    [/\bFerntree\b/, "Ft"],
    [/^Southern /, "Sthn "],
    [/\bNorth\b/, "Nth"],
    [/\bSouth\b/, "Sth"],
    [/\bPoint\b/, "Pt"],
    [/\bMount\b/, "Mt"],
    [/\bMiddle\b/, "Mid"],
    [/\bMelbourne\b/, "Melb"],
    [/ National\b/, " Nat"],
    [/ (Stn|SC|Int|Term|Vill|Res)$/, ""],
];

function shortenName(name, maxWidth) {
    let text = TIDY.reduce((result, [from, to]) => result.replace(from, to), name.trim()).trim();
    for (const [from, to] of SHORTEN) {
        if (textWidth(text) <= maxWidth) {
            break;
        }
        text = text.replace(from, to);
    }
    // Cut off whatever still doesn't fit, as the real signs do
    const full = text;
    while (text && textWidth(text) > maxWidth) {
        text = text.slice(0, -1);
    }
    if (text !== full) {
        // Don't leave just a letter or two of a word that's been cut
        text = text.replace(/ \S{0,2}$/, full[text.length] === " " ? "$&" : "").trimEnd();
    }
    return text;
}

// Lay out the lines of the sign, with the columns lined up.
// services: each { time, mins, destination } and either { route, accessible } or { platform, express }
// Returns the pieces of each line: { key, text, left }, with left in pixels
function layoutServices(services) {
    const columnWidth = key => _.max(services.map(service => textWidth(service[key])));
    const timeRight = columnWidth('time');

    return services.map(service => {
        const { time, destination, route, accessible, platform, express } = service;
        const mins = String(service.mins);
        const pieces = [];
        const add = (key, text, left) => pieces.push({ key, text, left });

        add('time', time, timeRight - textWidth(time));
        let left = timeRight + GAP;
        let right = SIGN_WIDTH - textWidth(mins);
        add('mins', mins, right);
        // Leave room for two digits, so that the columns to the left don't move around
        right = Math.min(right, SIGN_WIDTH - textWidth("00")) - GAP;

        if (route) {
            add('route', route, left);
            left += columnWidth('route') + GAP;
        }
        if (platform) {
            right -= textWidth(platform);
            add('platform', platform, right);
            right -= GAP;
        }
        if (express) {
            right -= textWidth("*");
            add('express', "*", right);
            right -= GAP;
        }

        const dest = shortenName(destination, right - left);
        add('dest', dest, left);

        // The destination matters more, so only if there's room
        const symbolLeft = right - textWidth("♿");
        if (accessible && left + textWidth(dest) + GAP <= symbolLeft) {
            add('accessible', "♿", symbolLeft);
        }
        return pieces;
    });
}

module.exports = { shortenName, layoutServices };
