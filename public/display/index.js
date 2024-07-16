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


const load = {};
const unload = {};

load.blank = function (side, data) {
    document.getElementById(side).innerHTML = "";
};

unload.blank = function (side) { };

load.freetext = function (side, data) {
    loadView('plaintext', side).then(() => {
        const val1 = document.querySelector(`#${side} img.line1`)
        val1.src = getTextURL(data.line1);
        const val2 = document.querySelector(`#${side} img.line2`)
        val2.src = getTextURL(data.line2);
    });
};

unload.freetext = function (side) { };

load.ip = function (side, data) {
    loadView('plaintext', side).then(() => {
        const val1 = document.querySelector(`#${side} img.line1`)
        val1.src = getTextURL("IP Address");
        const val2 = document.querySelector(`#${side} img.line2`)
        val2.src = getTextURL(" ");
        getIP().then((ip) => {
            val2.src = getTextURL(ip);
        })
    });
};

unload.ip = function (side) { };

load.pridemsg = function (side, data) {
    loadView('plaintext', side).then(() => {
        const val1 = document.querySelector(`#${side} img.line1`)
        const val2 = document.querySelector(`#${side} img.line2`)
        getPride().then((messages) => {
            let msg = _.find(messages, { 'id': data.msgid });
            val1.src = getTextURL(ifNotUndef(msg['1']));
            val2.src = getTextURL(ifNotUndef(msg['2']));
        })
    });
};

unload.pridemsg = function (side) { };


var metropid_util = {
    settings: {},
    elem: {},
    interval: 0
};

function metropid_refresh() {

    getDeparture(metropid_util.settings.station.id,metropid_util.filter).then((dep) => {
        metropid_util.elem.sched.src = getTextURL(dep.disp_scheduled);
        metropid_util.elem.dest.src = getTextURL(dep.disp_destination);
        metropid_util.elem.ttd.src = getTextURL(dep.disp_ttd);
        metropid_util.elem.desc.src = getTextURL(dep.disp_detail);
    })
}

load.metropid = function (side, data) {
    metropid_util.settings = data;
    loadView('metropid', side).then(() => {
        metropid_util.elem.sched = document.querySelector(`#${side} img.metropid_sched`)
        metropid_util.elem.dest = document.querySelector(`#${side} img.metropid_dest`)
        metropid_util.elem.ttd = document.querySelector(`#${side} img.metropid_ttd`)
        metropid_util.elem.desc = document.querySelector(`#${side} img.metropid_desc`)
        metropid_util.elem.sched.src = getTextURL(" ");
        metropid_util.elem.dest.src = getTextURL(" ");
        metropid_util.elem.ttd.src = getTextURL(" ");
        metropid_util.elem.desc.src = getTextURL(" ");

        metropid_util.filter = metropid_util.settings.filter;
        if (metropid_util.filter == "plat") {
            metropid_util.filter = metropid_util.settings.plats;
        }

        metropid_refresh();

        metropid_util.interval = setInterval(metropid_refresh,20000);

    });
};

unload.metropid = function (side) { 
    clearInterval(metropid_util.interval);
};


var currentMode = {
    a: null,
    b: null
};

getModes().then((modes) => {

    const socket = new WebSocket(`ws://${window.location.host}/api/state`);

    socket.addEventListener("message", (event) => {
        console.log("Message from server ", event.data);
        var state = JSON.parse(event.data);

        var modeA = state.sideA.mode;

        if (currentMode.a != null && modeA != currentMode.a) {
            unload[currentMode];
        }

        load[modeA]("sideA", state.sideA.data[modeA]);

    });
});


console.log("pid-display loaded");
