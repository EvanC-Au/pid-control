function getTextURL(text) {
    return `/text/${encodeURI(text)}`;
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

async function getIP() {
    const res = await fetch('/api/data/ip');
    const ip = await res.json();
    return ip;
}

async function getPride() {
    const res = await fetch('/api/pride');
    const pride = await res.json();
    return pride;
}

async function getDeparture(stopid, filter) {
    const res = await fetch(`/api/ptv/nextdeparture/metro/${stopid}/${filter}`)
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

descScrollTimeouts = {
    sideA: null,
    sideB: null
};




function startDescScroll(side, img) {
    const doScroll = () => {
        const width = img.naturalWidth;
        if (width <= 120) return;
        setTimeout(() => {
            anime.remove(img); // stop any existing animation
            const duration = (width / 60) * 1000; // 60px/s speed, so 240px in 4s
            anime({
                targets: img,
                translateX: -width,
                duration: duration,
                easing: 'linear',
                complete: () => {
                    descScrollTimeouts[side] = setTimeout(() => {
                        anime.set(img, { translateX: 0 });
                        startDescScroll(side, img);
                    }, 500);
                }
            });
        }, 3500);   // Wait 3.5 seconds before starting to scroll, to give people a chance to read before it starts moving.
    };

    if (img.complete && img.naturalWidth > 0) {
        doScroll();
    } else {
        img.addEventListener('load', doScroll);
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
        startDescScroll(side, text_util[side].elem.line1);
        startDescScroll(side, text_util[side].elem.line2);
    });
};

unload.freetext = function (side) {
    clearTimeout(descScrollTimeouts[side]);
};

load.ip = function (side, data) {
    return loadView('plaintext', side).then(() => {
        text_util[side].elem.line1 = document.querySelector(`#${side} img.line1`)
        text_util[side].elem.line1.src = getTextURL("IP Address");
        text_util[side].elem.line2 = document.querySelector(`#${side} img.line2`)
        text_util[side].elem.line2.src = getTextURL(" ");

        const line2 = text_util[side].elem.line2;
        const showIP = () => getIP().then((ip) => {
            line2.src = getTextURL(ip || "No network");
            if (!ip && line2.isConnected) {
                setTimeout(showIP, 1000);   // Keep checking for as long as this is on the display
            }
        });
        return showIP();
    });
};

unload.ip = function (side) { };

load.pridemsg = function (side, data) {
    loadView('plaintext', side).then(() => {
        text_util[side].elem.line1 = document.querySelector(`#${side} img.line1`)
        text_util[side].elem.line2 = document.querySelector(`#${side} img.line2`)
        getPride().then((messages) => {
            let msg = _.find(messages, { 'id': data.msgid });
            text_util[side].elem.line1.src = getTextURL(ifNotUndef(msg['1']));
            text_util[side].elem.line2.src = getTextURL(ifNotUndef(msg['2']));
            startDescScroll(side, text_util[side].elem.line2);
        })
    });
};

unload.pridemsg = function (side) {
    clearTimeout(descScrollTimeouts[side]);

};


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

    getDeparture(metropid_util[side].settings.station.id, metropid_util[side].filter).then((dep) => {
        clearTimeout(metropid_util[side].staleTimeout);
        metropid_util[side].staleTimeout = setTimeout(metropid_stale, METROPID_STALE_MS, side);

        let newDep = _.pick(dep, ["disp_scheduled", "disp_destination", "disp_ttd", "disp_detail"]);
        if (!(_.isEqual(metropid_util[side].currentDep, newDep))) {
            metropid_util[side].currentDep = newDep
            metropid_util[side].elem.sched.src = getBlankURL();
            metropid_util[side].elem.dest.src = getBlankURL();
            metropid_util[side].elem.ttd.src = getBlankURL();
            metropid_util[side].elem.desc.src = getBlankURL();

            // Tidy up description scroll - stop it and reset position, and clear timeout if it's waiting to restart
            anime.remove({
                targets: `#${side} .newscroll`
            });
            clearTimeout(descScrollTimeouts[side]);
            metropid_util[side].elem.desc.style.transform = 'translateX(0px)';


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
                metropid_util[side].elem.sched.src = getTextURL("NO TRAINS DEPART");
                metropid_util[side].elem.desc.src = getTextURL("FROM THIS PLATFORM");
                metropid_util[side].elem.dest.src = getBlankURL();
                metropid_util[side].elem.ttd.src = getBlankURL();
            }
            anime({
                targets: `#${side} .newscroll`,
                translateY: 0,
                delay: 750, duration: 300, easing: 'steps(8)',
                complete: () => {
                    startDescScroll(side, metropid_util[side].elem.desc);
                }
            })

        }
    }).catch((e) => {
        // Leave the last departure up; we'll try again at the next refresh
        console.error("Failed to refresh departure:", e.message);
    })
}

load.metropid = function (side, data) {
    metropid_util[side].settings = data;
    loadView('metropid', side).then(() => {
        metropid_util[side].elem.sched = document.querySelector(`#${side} img.metropid_sched`)
        metropid_util[side].elem.dest = document.querySelector(`#${side} img.metropid_dest`)
        metropid_util[side].elem.ttd = document.querySelector(`#${side} img.metropid_ttd`)
        metropid_util[side].elem.desc = document.querySelector(`#${side} img.metropid_desc`)
        metropid_util[side].elem.sched.src = getTextURL(" ");
        metropid_util[side].elem.dest.src = getTextURL(" ");
        metropid_util[side].elem.ttd.src = getTextURL(" ");
        metropid_util[side].elem.desc.src = getTextURL(" ");


        metropid_util[side].filter = metropid_util[side].settings.filter;
        if (metropid_util[side].filter == "plat") {
            metropid_util[side].filter = metropid_util[side].settings.plats;
        }

        metropid_refresh(side);

        metropid_util[side].interval = setInterval(metropid_refresh, 20000, side);

    });
};

unload.metropid = function (side) {
    clearInterval(metropid_util[side].interval);
    clearTimeout(metropid_util[side].staleTimeout);
    clearTimeout(descScrollTimeouts[side]);
};


var currentMode = {
    a: 'ip',
    b: 'blank'
};

// Init with IP address on side A, to show something while waiting for the server to send the first state
// Finish loading it before connecting, so it can't overwrite that state
load.blank("sideB");
Promise.all([getModes(), load.ip("sideA")]).then(() => {

    const socket = new WebSocket(`ws://${window.location.host}/api/state`);

    socket.addEventListener("message", (event) => {
        console.log("Message from server ", event.data);
        var state = JSON.parse(event.data);
        var modeA = state.sideA.mode;

        if (currentMode.a != null && modeA != currentMode.a) {
            unload[currentMode.a]("sideA");
        }

        load[modeA]("sideA", state.sideA.data[modeA]);
        currentMode.a = modeA;

        var modeB = state.linked ? modeA : state.sideB.mode;
        var modeBData = state.linked ? state.sideA.data[modeA] : state.sideB.data[modeB];

        if (currentMode.b != null && modeB != currentMode.b) {
            unload[currentMode.b]("sideB");
        }

        load[modeB]("sideB", modeBData);
        currentMode.b = modeB;

    });
});

console.log("pid-display loaded");
