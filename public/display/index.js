function getTextURL(text) {
    return `/text/${encodeURI(text)}`;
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
            let msg = _.find(messages,{'id': data.msgid});
            val1.src = getTextURL(ifNotUndef(msg['1']));
            val2.src = getTextURL(ifNotUndef(msg['2']));
        })
    });
};

unload.pridemsg = function (side) { };

getModes().then((modes) => {

    const socket = new WebSocket(`ws://${window.location.host}/api/state`);

    socket.addEventListener("message", (event) => {
        console.log("Message from server ", event.data);
        var state = JSON.parse(event.data);

        var modeA = state.sideA.mode;

        load[modeA]("sideA", state.sideA.data[modeA]);

    });
});


console.log("pid-display loaded");
