function getTextURL(text) {
    return `/text/${encodeURI(text)}`;
}

async function getModes() {
    const res = await fetch('/api/modes');
    const modes = await res.json();
    return modes;
}

getModes().then((modes) => {

    const socket = new WebSocket(`ws://${window.location.host}/api/state`);

    socket.addEventListener("message", (event) => {
        console.log("Message from server ", event.data);
        var state = JSON.parse(event.data);

        var modeA = state.sideA.mode;

        var route = `./views/${_.find(modes, {'id': modeA}).view}.html`;

        async function loadRoute() {
            const response = await fetch(route);
            const text = await response.text();
            document.getElementById("sideA").innerHTML = text;

            const val1 = document.querySelector("#sideA img.line1")
            val1.src = getTextURL(state.sideA.data[modeA].line1);
            const val2 = document.querySelector("#sideA img.line2")
            val2.src = getTextURL(state.sideA.data[modeA].line2);

        }

        loadRoute();

    });
});


console.log("pid-display loaded");
