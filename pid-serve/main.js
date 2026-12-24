console.log("PID Controller starting...");
console.log("");

const fs = require('fs');
const path = require('path');
const { spawn, exec, execFile } = require('child_process');
const express = require('express')
const axios = require('axios').default;
const app = express()
var expressWs = require('express-ws')(app);
const port = 80   // install-service.sh allows this without root
const sharp = require('sharp');
const { renderPixels, renderImage } = require('js-pixel-fonts');
const mptg = require('./mptg.json');
const modes = require('./modes.json');
const prideMessages = require('./pride.json');
const stationNameReplacements = require('./station-replacements.json');
var _ = require('lodash');
const { kill } = require('process');
var ip = require('ip');
const date_fns = require('date-fns');
const date_fns_tz = require('date-fns-tz');

// Local settings and credentials; not in git. See config.example.json
if (!fs.existsSync(path.join(__dirname, 'config.json'))) {
    console.error("pid-serve: config.json not found. Copy config.example.json to config.json and fill it in.");
    process.exit(1);
}
const config = require('./config.json');

const ptv = axios.create({
    baseURL: config.apiproxy.baseURL,
    timeout: 10000,
    auth: {
        username: config.apiproxy.username,
        password: config.apiproxy.password
    }
});

var shuttingDown = false;

var state = {
    'linked': true,
    'sideA': {
        'mode': 'ip',
        'data': {}
    },
    'sideB': {
        'mode': 'blank',
        'data': {}
    }
}

// The last state set by the user is kept in this file, so it survives a restart
const stateFile = path.join(__dirname, 'state.json');

function loadState() {
    if (!fs.existsSync(stateFile)) {
        return;
    }
    try {
        const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        if (!_.isString(saved?.sideA?.mode) || !_.isString(saved?.sideB?.mode)) {
            throw new Error("not a valid state");
        }
        state = saved;
    } catch (e) {
        console.error(`pid-serve: Ignoring saved state: ${e.message}`);
    }
}

function saveState() {
    try {
        // Write to a temporary file first, so losing power midway can't damage the saved state
        const file = fs.openSync(stateFile + '.tmp', 'w');
        try {
            fs.writeFileSync(file, JSON.stringify(state, null, 2));
            fs.fsyncSync(file);
        } finally {
            fs.closeSync(file);
        }
        fs.renameSync(stateFile + '.tmp', stateFile);
    } catch (e) {
        console.error(`pid-serve: Failed to save state: ${e.message}`);
    }
}

loadState();

app.listen(port, () => {
    console.log(`pid-serve: Server running on port ${port}`)
})


const cmdPidOutput = '../pid-output/output';
const cmdChromium = 'chromium-browser';
const optChromium = ['--kiosk',
    '--disable=gpu',
    '--display=:0',
    '--enable-logging=stderr',
    `http://localhost:${port}/display/`]

const RESPAWN_DELAY_MS = 2000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Running pid-output and Chromium processes
const children = new Set();

// Keep track of a child process, and start it again if it exits
function superviseChild(name, child, restart) {
    children.add(child);

    child.on('error', (err) => {
        console.error(`Failed to start ${name}: ${err.message}`);
    });

    child.on('close', (code) => {
        console.log(`${name} exited with code ${code}`);
        children.delete(child);
        if (!shuttingDown) {
            setTimeout(restart, RESPAWN_DELAY_MS);
        } else if (children.size === 0) {
            process.exit(0);
        }
    });
}

var killPidOutput = function () { };
function startPidOutput() {
    if (shuttingDown) {
        return;
    }
    const pidOutput = spawn(cmdPidOutput);
    superviseChild('pid-output', pidOutput, startPidOutput);

    pidOutput.stdout.on('data', (data) => {
        console.log(`pid-output: ${data}`);
    });

    pidOutput.stderr.on('data', (data) => {
        console.error(`pid-output: ${data}`);
    });

    killPidOutput = function () { pidOutput.kill() };
}

var killChromium = function () { };
function startChromium() {
    // Start with a clean profile each time, so there's no "restore pages" prompt after a power cut
    exec('rm -rf ~/.config/chromium/', () => {
        if (shuttingDown) {
            return;
        }
        const chromium = spawn(cmdChromium, optChromium);
        superviseChild('Chromium', chromium, startChromium);

        chromium.stdout.on('data', (data) => {
            console.log(`Chromium: ${data}`);
        });

        chromium.stderr.on('data', (data) => {
            if (data.includes("CONSOLE") || data.includes("Chrome version")) {
                console.log(`Chromium: ${data}`);
            }
        });

        killChromium = function () { chromium.kill() };
    });
}

// Check whether X11 is running and will let us in. If xset isn't installed, assume that it is.
function isX11Ready() {
    return new Promise(resolve => {
        execFile('xset', ['-display', ':0', 'q'], { timeout: 5000 }, err => resolve(!err || err.code === 'ENOENT'));
    });
}

async function startDisplay() {
    if (!(await isX11Ready())) {
        console.log("pid-serve: Waiting for X11...");
        while (!(await isX11Ready())) {
            await sleep(1000);
        }
        await sleep(5000);  // The desktop is still starting; let it finish so it doesn't end up on top of Chromium
    }
    startPidOutput();
    startChromium();
}
startDisplay();

function shutdown() {
    if (shuttingDown) {
        return;
    }
    console.log("pid-serve: Stopping...");
    shuttingDown = true;
    if (children.size === 0) {
        process.exit(0);
    }
    killChromium();
    killPidOutput();
    setTimeout(() => {
        children.forEach(child => child.kill('SIGKILL'));
        process.exit(0);
    }, 5000);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);


var ptvstatic_metrostations = [];
var ptvstatic_vlinestations = [];
var ptvstatic_keyMetroStations = {};

// Keep trying to load something from PTV until it works, e.g. if the network isn't up yet at boot
async function loadWithRetry(name, load) {
    let delay = 5000;
    while (true) {
        try {
            return await load();
        } catch (e) {
            // Only log the message; the full axios error includes the apiproxy password
            console.error(`pid-serve: Failed to load ${name}, retrying in ${delay / 1000}s: ${e.message}`);
        }
        await sleep(delay);
        delay = Math.min(delay * 2, 60000);
    }
}

async function getMetroStations() {
    const routes = await ptv.get("routes?route_types=0");
    const stations = [];

    await Promise.all(routes.data.routes.map(async (route) => {
        const routeStops = await ptv.get(`stops/route/${route.route_id}/route_type/0`)
        routeStops.data.stops.forEach(function (thisStop) {
            stations.push({ id: thisStop.stop_id, name: thisStop.stop_name.replace(/ Station$/, "") });
        })
    }))

    return _.sortedUniqBy(_.sortBy(stations, ['name']), 'id');
}

loadWithRetry("Metro stations", getMetroStations).then(stations => {
    ptvstatic_metrostations = stations;
    ptvstatic_keyMetroStations.fss = _.find(ptvstatic_metrostations, { "name": "Flinders Street" })?.id;
    ptvstatic_keyMetroStations.mce = _.find(ptvstatic_metrostations, { "name": "Melbourne Central" })?.id;
    ptvstatic_keyMetroStations.sss = _.find(ptvstatic_metrostations, { "name": "Southern Cross" })?.id;
    ptvstatic_keyMetroStations.thl = _.find(ptvstatic_metrostations, { "name": "Town Hall" })?.id;
})



async function getVlineStations() {
    const routes = await ptv.get("routes?route_types=3");
    const stations = [];

    await Promise.all(routes.data.routes.map(async (route) => {
        const routeStops = await ptv.get(`stops/route/${route.route_id}/route_type/3`)
        routeStops.data.stops.forEach(function (thisStop) {
            stations.push({ id: thisStop.stop_id, name: thisStop.stop_name.replace(/ Station$/, "") });
        })
    }))

    return _.sortedUniqBy(_.sortBy(stations, ['name']), 'id');
}

loadWithRetry("V/Line stations", getVlineStations).then(stations => {
    ptvstatic_vlinestations = stations;
})


app.use(express.json());
app.use(express.static('public'))
app.use(express.static(path.join(__dirname, '../pid-ui/dist')))   // The built version of pid-ui
app.get('/', (req, res) => {
    // Only gets here if there's no index.html in dist
    res.status(503).send("The UI hasn't been built yet. Run update.sh, or 'npm run build' in pid-ui.");
});
app.use('/lib/lodash', express.static('node_modules/lodash'))
app.use('/lib/anime', express.static('node_modules/animejs/lib'))


// The display page shows the IP address until it's sent a state. At startup, leave that up for a while
// before sending the saved state. The time starts when the display first connects, as Chromium can be slow to load.
// If the network isn't up yet, wait for it first, but not forever.
const STARTUP_IP_MS = 15000;
const NETWORK_WAIT_MS = 45000;
var startupDone = false;
var startupTimer = null;

// The IP address to show, or null if there's no network
function getNetworkAddress() {
    const address = ip.address();
    return /^(127|169\.254)\./.test(address) ? null : address;
}

function holdStartupIP(waitedMs = 0) {
    if (!getNetworkAddress() && waitedMs < NETWORK_WAIT_MS) {
        startupTimer = setTimeout(holdStartupIP, 1000, waitedMs + 1000);
    } else {
        startupTimer = setTimeout(updateState, STARTUP_IP_MS);
    }
}

app.ws('/api/state', function (ws, req) {
    if (startupDone) {
        ws.send(JSON.stringify(state));
    } else if (!startupTimer) {
        holdStartupIP();
    }
});
var stateWSServ = expressWs.getWss('/wsstate');

app.get('/text/*', (req, res) => {
    let text = [" "];
    if (req.params[0] != "" && req.params[0] != undefined) {
        text = req.params[0].split('\n')
    }

    res.set('Content-Type', 'image/x-png')

    if (text.length === 1) {
        renderImage(text[0], mptg, {
            background: [0, 0, 0, 255],
            foreground: [255, 255, 255],
            scale: 1
        }).pipe(res);
    } else {

        let lines = text;
        let lineData = lines.map(line => {
            let pixels = renderPixels(line, mptg);
            return {
                pixels,
                width: pixels[0] ? pixels[0].length : 0,
                height: pixels.length
            };
        });

        let maxHeight = lineData.length > 0 ? Math.max(...lineData.map(d => d.height)) : 0;
        let currentX = 0;
        let positions = [];
        lineData.forEach((data, index) => {
            let startX = currentX;
            let endX = startX + data.width;
            let nextX = Math.ceil(endX / 120) * 120;
            positions.push({ startX, data });
            if (index === lineData.length - 1) {
                currentX = endX;
            } else {
                currentX = nextX;
            }
        });

        let totalWidth = currentX;
        let totalHeight = maxHeight;

        if (totalWidth === 0 || totalHeight === 0) {
            // Empty image
            sharp(Buffer.alloc(1 * 1 * 4), { raw: { width: 1, height: 1, channels: 4 } }).png().pipe(res);
            return;
        }

        let buffer = Buffer.alloc(totalWidth * totalHeight * 4);

        // Fill entire buffer with black background
        for (let i = 0; i < buffer.length; i += 4) {
            buffer[i] = 0;       // r
            buffer[i + 1] = 0;   // g
            buffer[i + 2] = 0;   // b
            buffer[i + 3] = 255; // a (opaque)
        }

        positions.forEach(pos => {
            let { startX, data } = pos;
            for (let y = 0; y < data.height; y++) {
                for (let x = 0; x < data.width; x++) {
                    let pixel = data.pixels[y][x];
                    let r, g, b, a;
                    if (pixel === 1) {
                        r = 255; g = 255; b = 255; a = 255;
                    } else {
                        r = 0; g = 0; b = 0; a = 255;
                    }
                    let bufIndex = ((y * totalWidth + (startX + x)) * 4);
                    buffer[bufIndex] = r;
                    buffer[bufIndex + 1] = g;
                    buffer[bufIndex + 2] = b;
                    buffer[bufIndex + 3] = a;
                }
            }
        });

        sharp(buffer, { raw: { width: totalWidth, height: totalHeight, channels: 4 } }).png().pipe(res);
    }
})

app.get('/api/modes', (req, res) => { res.json(modes) });
app.get('/api/pride', (req, res) => { res.json(prideMessages) });
app.get('/api/state', (req, res) => { res.json(state) });

app.get('/api/data/ip', (req, res) => { res.json(getNetworkAddress()) });

app.put('/api/state', (req, res) => {
    let newState = { ...state, ...req.body };
    if (!(_.isEqual(state, newState))) {
        state = newState;
        saveState();
        updateState();
        console.log("pid-serve:",
            `Pushing updated state. Linked: ${state.linked} / Side A: ${state.sideA.mode} / Side B: ${state.sideB.mode}`)
    }
    res.json(state);
});

app.get('/api/sys/reload', (req, res) => {
    killChromium();
    killPidOutput();
    res.json("done");
});
app.get('/api/sys/reboot', (req, res) => {
    killChromium();
    setTimeout(() => {
        exec('sudo /sbin/shutdown -r now', function (msg) { console.log(msg) });
    }, 500);
    res.json("Rebooting...")
});
app.get('/api/sys/shutdown', (req, res) => {
    killChromium();
    setTimeout(() => {
        exec('sudo /sbin/shutdown now', function (msg) { console.log(msg) });
    }, 500);
    res.json("Shutting down...")
});

app.get('/api/ptv/stations/metro', (cReq, cRes) => {
    cRes.json(ptvstatic_metrostations);
});



app.get('/api/ptv/nextdeparture/metro/:stopid/:filter', (cReq, cRes) => {

    const getSingleSkip = (pattern) => {
        if (!pattern || !pattern.departures || !Array.isArray(pattern.departures)) {
            return null;
        }
        for (const departure of pattern.departures) {
            if (departure.skipped_stops && departure.skipped_stops.length > 0) {
                return departure.skipped_stops[0];
            }
        }
        return null;
    };

    async function getDeparture() {
        // This endpoint is pre-processed on the proxy
        const ptvdata = (await ptv.get(`departures/route_type/0/stop/${cReq.params.stopid}`)).data;

        const sortOrder = [
            "ttd",
            "scheduled_departure_utc",
            "platform_number"
        ]

        let departures = ptvdata.departures;

        let dep = {};


        switch (cReq.params.filter) {
            case "all":
            case "":
            case undefined:
                dep = _(departures).head();
                break;
            // case "up":
            //     dep = _(departures).filter(thisDep => {
            //         try {
            //             if (_.toUpper(ptvdata.runs[thisDep.run_ref].vehicle_position.direction) == "INBOUND") {
            //                 return thisDep
            //             }
            //         } catch {
            //             // Return nothing
            //         }
            //     }).head();
            //     break;
            // case "down":

            //     dep = _(departures).filter(thisDep => {
            //         try {
            //             if (_.toUpper(ptvdata.runs[thisDep.run_ref].vehicle_position.direction) == "OUTBOUND") {
            //                 return thisDep
            //             }
            //         } catch {
            //             // Return nothing
            //         }
            //     }).head();
            //     break;
            default:
                // Specific plaforms
                // If you don't give valid platform numbers you just won't get any results
                let plats = _(cReq.params.filter).split(",")
                    .map(_.trim)
                    .map(_.toUpper)
                    .value();
                dep = _(departures).filter(thisDep => {
                    return _.includes(plats, thisDep.platform_number.toUpperCase())
                }).head();

        }

        if (typeof dep == "undefined") {
            dep = false;
        } else {

            const run = (await ptv.get(`runs/${dep.run_ref}?expand=All`)).data.runs[0];

            let dest = run.destination_name.toUpperCase();

            // Get the stopping pattern, sort it, then filter it down to only include remaining stops
            const pattern = (await ptv.get(`pattern/run/${dep.run_ref}/route_type/0?include_skipped_stops=true&expand=Stop`)).data;
            pattern.departures = _.sortBy(pattern.departures, 'departure_sequence');
            const startIndex = _.findIndex(pattern.departures, { 'stop_id': dep.stop_id });
            if (startIndex >= 0) {
                pattern.departures = pattern.departures.slice(startIndex);
            }

            let expressCount = 0;
            pattern.departures.forEach(stop => {
                if (stop.skipped_stops && stop.skipped_stops.length > 0) {
                    expressCount += stop.skipped_stops.length;
                }
            });

            switch (dest) {
                case "PARLIAMENT":
                case "FLAGSTAFF":
                    // If the run goes via FSS, should show "FLINDERS ST"
                    if (_.some(pattern.departures, { "stop_id": ptvstatic_keyMetroStations.fss })) {
                        dep.disp_destination = "FLINDERS ST"
                    } else {
                        dep.disp_destination = dest;
                    }
                    break;
                case "FLINDERS STREET":
                case "SOUTHERN CROSS":
                    // If the run includes a stop at MCE, should show "CITY LOOP"
                    if (_.some(pattern.departures, { "stop_id": ptvstatic_keyMetroStations.mce })) {
                        dep.disp_destination = "CITY LOOP"
                    } else {
                        dep.disp_destination = dest;
                    }
                    break;
                default:
                    dep.disp_destination = dest;
            }

            dep.disp_destination = stationNameReplacements[dep.disp_destination] || dep.disp_destination;
            dep.disp_scheduled = date_fns_tz.formatInTimeZone(dep.scheduled_departure_utc, 'Australia/Melbourne', 'h:mm')
            dep.disp_ttd = dep.ttd <= 0 ? "NOW" : dep.ttd;

            const normaliseStopName = stop => {
                const name = stop.stop_name || "";
                if (!name) {
                    const station = _.find(ptvstatic_metrostations, { id: stop.stop_id }) || _.find(ptvstatic_vlinestations, { id: stop.stop_id });
                    return station ? station.name : `Stop ${stop.stop_id}`;
                }
                return name.replace(/ Station$/i, "");
            };


            if (pattern.departures.length <= 2) {
                dep.disp_detail = "";
            }
            else if (expressCount === 0) {
                dep.disp_detail = "Stops All Stations";
            } else if (expressCount === 1) {
                dep.disp_detail = "Stops all stations except " + normaliseStopName(getSingleSkip(pattern));
            } else if (expressCount > 1) {
                let prefix = "";
                if (expressCount <= 5) {
                    prefix = "Limited Express\n";
                } else {
                    prefix = "Express\n";
                }

                let segments = [];
                let remainingStops = pattern.departures;
                let skippedLast = false;

                while (remainingStops.length > 0) {
                    if (remainingStops[0].skipped_stops && remainingStops[0].skipped_stops.length > 0) {
                        let thisStop = pattern.stops[remainingStops[0].stop_id].stop_name;
                        let nextStop = pattern.stops[remainingStops[1].stop_id].stop_name;
                        segments.push(`runs express from ${thisStop} to ${nextStop}`);
                        remainingStops = remainingStops.slice(1);
                    } else {
                        let nextExpress = _.find(remainingStops, stop => stop.skipped_stops && stop.skipped_stops.length > 0);
                        if (!nextExpress) { // Must be last segment with no more express stops
                            nextExpress = _.last(remainingStops);
                            remainingStops = [];
                            let nextStop = pattern.stops[nextExpress.stop_id].stop_name;
                            segments.push(`then stops all stations to ${nextStop}`);
                        } else {
                            remainingStops = _.slice(remainingStops, _.indexOf(remainingStops, nextExpress));
                            let nextStop = pattern.stops[nextExpress.stop_id].stop_name;
                            segments.push(`stops all stations to ${nextStop}`);
                        }

                    }
                }

                let text = _.upperFirst(segments.join(", "));

                dep.disp_detail = `${prefix}${text}`;

            } else {
                dep.disp_detail = "";
            }
        }

        return dep
    }

    getDeparture().then(dep => {
        cRes.json(dep);
    }).catch(e => {
        console.error(`pid-serve: Failed to get next departure: ${e.message}`);
        cRes.status(502).json({ error: "Failed to get next departure" });
    })
});


app.get('/api/ptv/stations/vline', (cReq, cRes) => {
    cRes.json(ptvstatic_vlinestations);
});


function updateState() {
    clearTimeout(startupTimer);
    startupTimer = null;
    if (stateWSServ.clients.size === 0) {
        return; // Nothing to update yet; the display gets the state after it connects
    }
    startupDone = true;
    stateWSServ.clients.forEach(function (client) {
        client.send(JSON.stringify(state))
    });
}