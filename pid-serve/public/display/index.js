function getTextURL(text) {
    return `/text/${encodeURIComponent(text)}`;
}

function getBlankURL() {
    return getTextURL(" ");
}

async function getModes() {
    const res = await fetch('/api/modes');
    const modes = await res.json();
    return modes;
}

async function loadView(view, side) {
    const response = await fetch(`./views/${view}.html`);
    const text = await response.text();
    document.getElementById(side).innerHTML = text;
}

async function getIPs() {
    const res = await fetch('/api/data/ip');
    const addresses = await res.json();
    return addresses;
}

async function getPride() {
    const res = await fetch('/api/pride');
    const pride = await res.json();
    return pride;
}

async function getDeparture(path) {
    const res = await fetch(`/api/ptv/nextdeparture/${path}`)
    if (!res.ok) {
        throw new Error(`Next departure request failed: ${res.status}`);
    }
    const departure = await res.json();
    return departure;
}

function ifNotUndef(input) {
    if (_.isUndefined(input)) {
        return " ";
    } else {
        return input;
    }
}

// Stop an image's scrolling, including any wait before it starts or repeats, and put it back to the start
function stopDescScroll(img) {
    img.onload = null;
    clearTimeout(img.scrollTimeout);
    anime.remove(img);
    img.style.transform = 'translateX(0px)';
}

function startDescScroll(img) {
    const doScroll = () => {
        const width = img.naturalWidth;
        if (width <= 120) return;
        img.scrollTimeout = setTimeout(() => {
            const duration = (width / 60) * 1000; // 60px/s speed, so 240px in 4s
            anime({
                targets: img,
                translateX: -width,
                duration: duration,
                easing: 'linear',
                complete: () => {
                    img.scrollTimeout = setTimeout(() => {
                        anime.set(img, { translateX: 0 });
                        startDescScroll(img);
                    }, 500);
                }
            });
        }, 3500);   // Wait 3.5 seconds before starting to scroll, to give people a chance to read before it starts moving.
    };

    if (img.complete && img.naturalWidth > 0) {
        doScroll();
    } else {
        img.onload = doScroll;
    }
}


const load = {};
const unload = {};

load.blank = function (side, data) {
    document.getElementById(side).innerHTML = "";
};

unload.blank = function (side) { };

var text_util = {
    sideA: {
        elem: {},
    },
    sideB: {
        elem: {},
    }
}

load.freetext = function (side, data) {
    loadView('plaintext', side).then(() => {
        text_util[side].elem.line1 = document.querySelector(`#${side} img.line1`)
        text_util[side].elem.line1.src = getTextURL(data.line1);
        text_util[side].elem.line2 = document.querySelector(`#${side} img.line2`)
        text_util[side].elem.line2.src = getTextURL(data.line2);
        startDescScroll(text_util[side].elem.line1);
        startDescScroll(text_util[side].elem.line2);
    });
};

unload.freetext = function (side) {
    _.forEach(text_util[side].elem, stopDescScroll);
};

const IP_PAGE_MS = 4000;
var ip_util = { sideA: {}, sideB: {} };

// Shows each address in turn. Asks again each time, so changes to the network show up
async function ip_show(util, line1, line2, index) {
    let addresses = null;
    try {
        addresses = await getIPs();
    } catch (e) {
        console.error("Failed to get IP addresses:", e.message);
    }
    if (util.stopped) {
        return;
    }
    if (addresses) {
        const showing = addresses[index % addresses.length];
        const title = getTextURL(addresses.length > 1 ? `IP Address (${showing.name})` : "IP Address");
        const address = getTextURL(showing?.address ?? "No network");
        if (line1.getAttribute('src') !== title) {
            line1.src = title;
        }
        if (line2.getAttribute('src') !== address) {
            line2.src = address;
        }
    }
    util.timeout = setTimeout(ip_show, addresses?.length ? IP_PAGE_MS : 1000, util, line1, line2, index + 1);
}

load.ip = function (side, data) {
    const util = { stopped: false };
    ip_util[side] = util;
    return loadView('plaintext', side).then(() => {
        const line1 = document.querySelector(`#${side} img.line1`);
        const line2 = document.querySelector(`#${side} img.line2`);
        line1.src = getTextURL("IP Address");
        line2.src = getTextURL(" ");
        return ip_show(util, line1, line2, 0);
    });
};

unload.ip = function (side) {
    ip_util[side].stopped = true;
    clearTimeout(ip_util[side].timeout);
};

load.pridemsg = function (side, data) {
    loadView('plaintext', side).then(() => {
        text_util[side].elem.line1 = document.querySelector(`#${side} img.line1`)
        text_util[side].elem.line2 = document.querySelector(`#${side} img.line2`)
        getPride().then((messages) => {
            let msg = _.find(messages, { 'id': data.msgid });
            text_util[side].elem.line1.src = getTextURL(ifNotUndef(msg['1']));
            text_util[side].elem.line2.src = getTextURL(ifNotUndef(msg['2']));
            startDescScroll(text_util[side].elem.line2);
        })
    });
};

unload.pridemsg = function (side) {
    _.forEach(text_util[side].elem, stopDescScroll);
};


// Used by both Metro PID and V/Line PID
var metropid_util = {
    sideA: {
        settings: {},
        elem: {},
        interval: 0,
        currentDep: {}
    },
    sideB: {
        settings: {},
        elem: {},
        interval: 0,
        currentDep: {}
    }
};



const METROPID_STALE_MS = 120000;

// Called when there's been no successful refresh for a while. Blank the minutes, as they're no longer right, but leave the rest up
function metropid_stale(side) {
    metropid_util[side].elem.ttd.src = getBlankURL();
    // Forget the old minutes, so the next successful refresh always redraws
    metropid_util[side].currentDep = _.omit(metropid_util[side].currentDep, "disp_ttd");
}

function metropid_refresh(side) {

    const settings = metropid_util[side].settings;
    getDeparture(metropid_util[side].path).then((dep) => {
        if (metropid_util[side].settings !== settings) {
            return; // The mode or station was changed while we were waiting
        }
        clearTimeout(metropid_util[side].staleTimeout);
        metropid_util[side].staleTimeout = setTimeout(metropid_stale, METROPID_STALE_MS, side);

        let newDep = _.pick(dep, ["disp_scheduled", "disp_destination", "disp_ttd", "disp_detail"]);
        if (!(_.isEqual(metropid_util[side].currentDep, newDep))) {
            metropid_util[side].currentDep = newDep
            metropid_util[side].elem.sched.src = getBlankURL();
            metropid_util[side].elem.dest.src = getBlankURL();
            metropid_util[side].elem.ttd.src = getBlankURL();
            metropid_util[side].elem.desc.src = getBlankURL();

            // Tidy up description scroll
            stopDescScroll(metropid_util[side].elem.desc);

            anime({
                targets: `#${side} .newscroll`,
                translateY: 8,
                delay: 0,
                duration: 0
            })
            if (dep) {
                metropid_util[side].elem.sched.src = getTextURL(dep.disp_scheduled);
                metropid_util[side].elem.dest.src = getTextURL(dep.disp_destination);
                metropid_util[side].elem.ttd.src = getTextURL(dep.disp_ttd);
                metropid_util[side].elem.desc.src = getTextURL(dep.disp_detail);
            } else {
                metropid_util[side].elem.sched.src = getTextURL(metropid_util[side].noTrains[0]);
                metropid_util[side].elem.desc.src = getTextURL(metropid_util[side].noTrains[1]);
                metropid_util[side].elem.dest.src = getBlankURL();
                metropid_util[side].elem.ttd.src = getBlankURL();
            }
            anime({
                targets: `#${side} .newscroll`,
                translateY: 0,
                delay: 750, duration: 300, easing: 'steps(8)',
                complete: () => {
                    startDescScroll(metropid_util[side].elem.desc);
                }
            })

        }
    }).catch((e) => {
        // Leave the last departure up; we'll try again at the next refresh
        console.error("Failed to refresh departure:", e.message);
    })
}

// path: where to get the next departure from. noTrains: the two lines to show when there isn't one
function metropid_load(side, data, path, noTrains) {
    metropid_util[side].settings = data;
    metropid_util[side].path = path;
    metropid_util[side].noTrains = noTrains;
    metropid_util[side].currentDep = null;  // Nothing shown yet, so the first refresh always draws
    loadView('metropid', side).then(() => {
        if (metropid_util[side].settings !== data) {
            return; // The mode or station was changed while we were waiting
        }
        metropid_util[side].elem.sched = document.querySelector(`#${side} img.metropid_sched`)
        metropid_util[side].elem.dest = document.querySelector(`#${side} img.metropid_dest`)
        metropid_util[side].elem.ttd = document.querySelector(`#${side} img.metropid_ttd`)
        metropid_util[side].elem.desc = document.querySelector(`#${side} img.metropid_desc`)
        metropid_util[side].elem.sched.src = getTextURL(" ");
        metropid_util[side].elem.dest.src = getTextURL(" ");
        metropid_util[side].elem.ttd.src = getTextURL(" ");
        metropid_util[side].elem.desc.src = getTextURL(" ");

        metropid_refresh(side);

        metropid_util[side].interval = setInterval(metropid_refresh, 20000, side);

    });
}

load.metropid = function (side, data) {
    const filter = (data.filter == "plat" ? data.plats : data.filter) || "all";
    metropid_load(side, data, `metro/${data.station?.id}/${filter}`, ["NO TRAINS DEPART", "FROM THIS PLATFORM"]);
};

load.vlinepid = function (side, data) {
    metropid_load(side, data, `vline/${data.station?.id}/${data.filter || "all"}?countdown=${data.countdown}`, ["Welcome to", data.station?.name]);
};

unload.metropid = function (side) {
    clearInterval(metropid_util[side].interval);
    clearTimeout(metropid_util[side].staleTimeout);
    metropid_util[side].settings = null;
    if (metropid_util[side].elem.desc) {
        stopDescScroll(metropid_util[side].elem.desc);
    }
};

unload.vlinepid = unload.metropid;


const smartbus_types = { 0: "train", 1: "tram", 2: "bus" };   // PTV's route types
var smartbus_util = { sideA: {}, sideB: {} };

function smartbus_draw(side) {
    const { lines, stale, type } = smartbus_util[side];
    const showing = _.isEmpty(lines)
        ? [`No ${smartbus_types[type]} services at`, "this time"].map(text => [{ key: 'message', text, left: 0 }])
        : lines;

    document.querySelectorAll(`#${side} .smartbus_line`).forEach((line, i) => {
        // When there hasn't been an update for a while the minutes aren't right any more, but leave the rest up
        const pieces = _.reject(showing[i], piece => stale && piece.key === 'mins');
        _.differenceBy([...line.children], pieces, piece => piece.key ?? piece.dataset.key).forEach(img => img.remove());
        pieces.forEach(({ key, text, left }) => {
            let img = line.querySelector(`[data-key="${key}"]`);
            if (!img) {
                img = document.createElement('img');
                img.className = 'abs';
                img.dataset.key = key;
                line.append(img);
            }
            img.style.left = `${left}px`;
            if (img.getAttribute('src') !== getTextURL(text)) {
                img.src = getTextURL(text);
            }
        });
    });
}

function smartbus_refresh(side) {
    const util = smartbus_util[side];
    fetch(util.path).then(async (res) => {
        if (!res.ok) {
            throw new Error(`Smartbus request failed: ${res.status}`);
        }
        const lines = await res.json();
        if (smartbus_util[side] !== util) {
            return; // The mode or stop was changed while we were waiting
        }
        clearTimeout(util.staleTimeout);
        util.staleTimeout = setTimeout(() => {
            util.stale = true;
            smartbus_draw(side);
        }, METROPID_STALE_MS);
        util.stale = false;
        util.lines = lines;
        smartbus_draw(side);
    }).catch((e) => {
        // Leave the last services up; we'll try again at the next refresh
        console.error("Failed to refresh services:", e.message);
    });
}

load.smartbus = function (side, data) {
    const util = {
        type: data.stop?.type,
        path: `/api/ptv/nextdepartures/smartbus/${data.stop?.type}/${data.stop?.id}?directions=${encodeURIComponent(data.directions || "")}`
    };
    smartbus_util[side] = util;
    loadView('smartbus', side).then(() => {
        if (smartbus_util[side] !== util) {
            return; // The mode or stop was changed while we were waiting
        }
        smartbus_refresh(side);
        util.interval = setInterval(smartbus_refresh, 20000, side);
    });
};

unload.smartbus = function (side) {
    clearInterval(smartbus_util[side].interval);
    clearTimeout(smartbus_util[side].staleTimeout);
    smartbus_util[side] = {};
};


var clips_util = { sideA: {}, sideB: {} };

async function clips_get(path) {
    const res = await fetch(`/api/clips${path}`);
    if (!res.ok) {
        throw new Error(`Clip request failed: ${res.status}`);
    }
    return res.json();
}

// Play a clip once. Finishes early if stopped
async function clips_play(util, canvas, clip) {
    const { width, height, delays } = clip;
    const dots = Uint8Array.from(atob(clip.dots), char => char.charCodeAt(0));
    const context = canvas.getContext('2d');
    const image = context.createImageData(width, height);
    const size = width * height;
    let due = performance.now();

    for (let frame = 0; frame < delays.length && !util.stopped; frame++) {
        due += delays[frame];
        if (due < performance.now() && frame < delays.length - 1) {
            continue;   // Running late, so skip this one to catch up
        }
        for (let i = 0; i < size; i++) {
            const bit = frame * size + i;
            const value = dots[bit >> 3] & (0x80 >> (bit & 7)) ? 255 : 0;
            image.data.set([value, value, value, 255], i * 4);
        }
        context.putImageData(image, 0, 0);
        await new Promise(resolve => setTimeout(resolve, due - performance.now()));
    }
}

async function clips_run(util, side, data) {
    const element = document.getElementById(side);
    let name = null;    // The clip that's playing
    let ready = null;   // The next one, which loads while this one plays

    // Asks again each time, so changes to the clips and their settings show up
    const loadNext = async () => {
        try {
            const names = _.map(await clips_get(""), 'name');
            const next = data.clip
                ? _.find(names, item => item === data.clip)
                : names[(names.indexOf(name) + 1) % names.length];
            return next ? { name: next, clip: await clips_get(`/${encodeURIComponent(next)}/frames`) } : { none: true };
        } catch (e) {
            console.error("Failed to load clip:", e.message);
            return null;
        }
    };

    let playing = await loadNext();
    while (!util.stopped) {
        if (playing?.clip) {
            let canvas = element.querySelector('canvas');
            if (!canvas) {
                canvas = document.createElement('canvas');
                canvas.width = playing.clip.width;
                canvas.height = playing.clip.height;
                canvas.style.display = 'block';
                element.replaceChildren(canvas);
            }
            name = playing.name;
            ready = loadNext();
            await clips_play(util, canvas, playing.clip);
            // If the next one couldn't be loaded, play this one again
            playing = await ready || playing;
        } else {
            if (playing?.none) {
                const message = document.createElement('img');
                message.src = getTextURL("No clips to play");
                message.className = 'plainline';
                element.replaceChildren(message);
            }
            await new Promise(resolve => setTimeout(resolve, 5000));
            if (!util.stopped) {
                playing = await loadNext();
            }
        }
    }
}

load.clips = function (side, data) {
    const util = { stopped: false };
    clips_util[side] = util;
    document.getElementById(side).innerHTML = "";
    clips_run(util, side, data);
};

unload.clips = function (side) {
    clips_util[side].stopped = true;
};


const AIRPORT_PAGE_MS = 7000;
const AIRPORT_REFRESH_MS = 30000;   // The server decides when to really get new flights
var airport_util = { sideA: {}, sideB: {} };

async function airport_draw(util, side, page) {
    const lines = page.lines.map(pieces => {
        const line = document.createElement('div');
        line.className = 'newscroll';
        pieces.forEach(({ text, left }) => {
            const img = document.createElement('img');
            img.className = 'abs';
            img.style.left = `${left}px`;
            img.src = getTextURL(text);
            line.append(img);
        });
        return line;
    });
    // Have it all ready first, so that both lines scroll in together
    const images = lines.flatMap(line => [...line.children]);
    await Promise.all(images.map(img => img.decode().catch(() => { })));
    if (util.stopped) {
        return;
    }
    anime.remove(util.lines);
    anime.set(lines, { translateY: 8 });
    document.querySelectorAll(`#${side} .smartbus_line`).forEach((line, i) => line.replaceChildren(lines[i]));
    util.lines = lines;
    anime({ targets: lines, translateY: 0, duration: 300, easing: 'steps(8)' });
}

async function airport_run(util, side, path) {
    let pages = [];
    let refreshed = -Infinity;
    let index = -1;
    let shown = null;

    while (!util.stopped) {
        if (performance.now() - refreshed >= AIRPORT_REFRESH_MS) {
            try {
                const res = await fetch(path);
                if (!res.ok) {
                    throw new Error(`request failed: ${res.status}`);
                }
                pages = await res.json();
                refreshed = performance.now();
                // Carry on from the flight that's showing. If it has left, the next one takes its place
                const position = _.findIndex(pages, { key: shown?.key });
                index = position >= 0 ? position : index - 1;
            } catch (e) {
                // Keep going through the flights we have
                console.error("Failed to refresh flights:", e.message);
            }
        }
        if (pages.length && !util.stopped) {
            index = (Math.max(index, -1) + 1) % pages.length;
            if (!_.isEqual(shown, pages[index])) {
                shown = pages[index];
                await airport_draw(util, side, shown);
            }
        }
        await new Promise(resolve => setTimeout(resolve, AIRPORT_PAGE_MS));
    }
}

load.airport = function (side, data) {
    const util = { stopped: false, lines: [] };
    airport_util[side] = util;
    const query = new URLSearchParams({ terminal: data.terminal || "", count: data.count || "" });
    loadView('airport', side).then(() => {
        if (!util.stopped) {
            airport_run(util, side, `/api/airports/${data.airport?.icao || "none"}/departures?${query}`);
        }
    });
};

unload.airport = function (side) {
    airport_util[side].stopped = true;
    anime.remove(airport_util[side].lines);
};


// What each side is showing now
var current = {
    sideA: { mode: 'ip' },
    sideB: { mode: 'blank' }
};

function setMode(side, mode, data) {
    if (!load[mode]) {
        console.log(`Mode ${mode} isn't available yet, showing blank`);
        mode = 'blank';
    }

    const next = { mode, data };
    if (_.isEqual(current[side], next)) {
        return; // Only the other side has changed
    }

    unload[current[side].mode](side);
    current[side] = next;
    load[mode](side, data);
}

// Init with IP address on side A, to show something while waiting for the server to send the first state
// Finish loading it before connecting, so it can't overwrite that state
load.blank("sideB");
Promise.all([getModes(), load.ip("sideA")]).then(() => {

    const socket = new WebSocket(`ws://${window.location.host}/api/state`);

    socket.addEventListener("message", (event) => {
        console.log("Message from server ", event.data);
        var state = JSON.parse(event.data);
        const { sideA, sideB, linked } = state;

        setMode('sideA', sideA.mode, sideA.data[sideA.mode]);

        const showOnB = linked ? sideA : sideB;
        setMode('sideB', showOnB.mode, showOnB.data[showOnB.mode]);

    });
});

console.log("pid-display loaded");
