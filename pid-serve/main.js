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
const { tidyVlineStops, isCityCircle, describeVia, describePattern } = require('./stopping-pattern.js');
const { layoutServices } = require('./smartbus.js');
const clips = require('./clips.js');
const { createAirportFid } = require('./airport.js');
const { createBrightness } = require('./brightness.js');
const { createWifi, WifiError } = require('./wifi.js');
var _ = require('lodash');
const { kill } = require('process');
const os = require('os');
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

const airportFid = createAirportFid({ apiKey: config.aeroapiKey });
const brightness = createBrightness();
const wifi = createWifi();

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
    brightness.flush();  // Save it now if it's just been changed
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
    ptvstatic_keyMetroStations.fgs = _.find(ptvstatic_metrostations, { "name": "Flagstaff" })?.id;
    ptvstatic_keyMetroStations.par = _.find(ptvstatic_metrostations, { "name": "Parliament" })?.id;
    ptvstatic_keyMetroStations.thl = _.find(ptvstatic_metrostations, { "name": "Town Hall" })?.id;
})



// Includes the coach stops on V/Line's routes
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

const CONNECTION_NAMES = [
    [/^(eth|en)/i, "Ethernet"],
    [/^(wl|wi-?fi)/i, "Wi-Fi"],
    [/^(tun|wg|tailscale)/i, "VPN"],
];

// The IP addresses to show: { name, address } for each connection. Empty if there's no network
function getNetworkAddresses() {
    const addresses = _.flatMap(os.networkInterfaces(), (entries, id) => entries
        .filter(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith("169.254."))
        .map(({ address }) => ({ id, address })));

    return _(addresses)
        .reject(({ id }) => /^(docker|veth|br-|virbr)/.test(id))    // Only used inside the Pi
        .map(({ id, address }) => ({ name: _.find(CONNECTION_NAMES, ([pattern]) => pattern.test(id))?.[1] ?? id, address }))
        .sortBy('name')
        .value();
}

function holdStartupIP(waitedMs = 0) {
    if (!getNetworkAddresses().length && waitedMs < NETWORK_WAIT_MS) {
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

// Phones and computers often type these, but the font only has the plain versions
const PLAIN_CHARACTERS = [
    [/[‘’‛′]/g, "'"],
    [/[“”„″]/g, '"'],
    [/[‐‑‒–—―−]/g, "-"],
    [/…/g, "..."],
    [/\s*\t\s*|\u00a0/g, " "],
    [/[\u0300-\u036f]/g, ""],     // Accents, after normalize has split them from their letters
];

function toPlainText(text) {
    return PLAIN_CHARACTERS.reduce((result, [from, to]) => result.replace(from, to), text.normalize('NFD'));
}

app.get('/text/*', (req, res) => {
    let text = [" "];
    if (req.params[0] != "" && req.params[0] != undefined) {
        text = toPlainText(req.params[0]).split('\n')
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

app.get('/api/data/ip', (req, res) => { res.json(getNetworkAddresses()) });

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

app.get('/api/brightness', (req, res) => { res.json(brightness.get()) });

app.put('/api/brightness', (req, res) => {
    if (!brightness.set(req.body.percent)) {
        res.status(400).json({ error: "percent must be a number" });
        return;
    }
    res.json(brightness.get());
});

// Run a Wi-Fi request, and pass on errors that the user can fix
async function handleWifi(cRes, action) {
    try {
        cRes.json(await action() ?? "done");
    } catch (e) {
        if (e instanceof WifiError) {
            cRes.status(400).json({ error: e.message });
        } else {
            console.error(`pid-serve: Wi-Fi request failed: ${e.message}`);
            cRes.status(500).json({ error: "Couldn't use the Pi's Wi-Fi settings" });
        }
    }
}

app.get('/api/wifi', (req, res) => handleWifi(res, () => wifi.getStatus({ scan: Boolean(req.query.scan) })));
// These two start joining; the status says how it went
app.post('/api/wifi/join', (req, res) => handleWifi(res, () => wifi.join(req.body)));
app.post('/api/wifi/saved/:uuid/join', (req, res) => handleWifi(res, () => wifi.joinSaved(req.params.uuid)));
app.delete('/api/wifi/saved/:uuid', (req, res) => handleWifi(res, () => wifi.forget(req.params.uuid)));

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



// The name to show for a stop in a stopping pattern
function getStopName(stop, pattern) {
    const id = stop.stop_id;
    const name = stop.stop_name   // Only skipped stops have their own name
        || pattern.stops?.[id]?.stop_name
        || _.find(ptvstatic_metrostations, { id })?.name
        || _.find(ptvstatic_vlinestations, { id })?.name
        || `Stop ${id}`;
    return name.trim().replace(/( Railway)? Station$/i, "");
}

// Get something from PTV that doesn't include live times, e.g. stopping patterns or V/Line's timetables.
// Some of these are large and slow, so keep them for a while instead of asking again at every refresh
const PTV_CACHE_MS = 5 * 60 * 1000;
const ptvCache = new Map();

async function getCachedData(url) {
    const now = Date.now();
    ptvCache.forEach((entry, key) => {
        if (now - entry.time > PTV_CACHE_MS) {
            ptvCache.delete(key);
        }
    });
    if (!ptvCache.has(url)) {
        ptvCache.set(url, { time: now, data: (await ptv.get(url)).data });
    }
    return ptvCache.get(url).data;
}

// Where a Metro train is shown as going, and its stopping pattern from this station onwards
async function getMetroTrain(dep) {
    const run = (await getCachedData(`runs/${dep.run_ref}?expand=All`)).runs[0];

    let destination;
    let dest = run.destination_name.trim().toUpperCase();   // PTV can include a trailing space

    // Get the stopping pattern, sort it, then filter it down to only include remaining stops
    const pattern = { ...await getCachedData(`pattern/run/${dep.run_ref}/route_type/0?include_skipped_stops=true&expand=Stop`) };
    pattern.departures = _.sortBy(pattern.departures, 'departure_sequence');
    const cityCircle = isCityCircle(pattern.departures, ptvstatic_keyMetroStations);
    // Some trains stop at the same station twice, so match the time as well
    let startIndex = _.findIndex(pattern.departures, _.pick(dep, ['stop_id', 'scheduled_departure_utc']));
    if (startIndex < 0) {
        startIndex = _.findIndex(pattern.departures, { 'stop_id': dep.stop_id });
    }
    if (startIndex >= 0) {
        pattern.departures = pattern.departures.slice(startIndex);
    }

    const { sss, fgs, mce, par } = ptvstatic_keyMetroStations;
    const atLoopStation = _.includes([sss, fgs, mce, par], dep.stop_id);

    switch (dest) {
        case "PARLIAMENT":
        case "FLAGSTAFF":
            // If the run is yet to go via FSS, should show "FLINDERS ST"
            if (_.some(_.tail(pattern.departures), { "stop_id": ptvstatic_keyMetroStations.fss })) {
                destination = "FLINDERS ST"
            } else {
                destination = dest;
            }
            break;
        case "FLINDERS STREET":
        case "SOUTHERN CROSS":
            // If the run includes a stop at MCE, should show "CITY LOOP",
            // except that the loop stations themselves show "FLINDERS ST"
            if (_.some(pattern.departures, { "stop_id": ptvstatic_keyMetroStations.mce })
                && !(dest === "FLINDERS STREET" && atLoopStation)) {
                destination = "CITY LOOP"
            } else {
                destination = dest;
            }
            break;
        default:
            destination = dest;
    }

    // City Circle (CCL) trains only show as that at FSS itself, then "FLINDERS ST" around the loop
    if (cityCircle) {
        destination = dep.stop_id === ptvstatic_keyMetroStations.fss ? "CITY CIRCLE" : "FLINDERS ST";
    }

    return { destination, pattern };
}

app.get('/api/ptv/nextdeparture/metro/:stopid/:filter', (cReq, cRes) => {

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

            const { destination, pattern } = await getMetroTrain(dep);

            dep.disp_destination = stationNameReplacements[destination] || destination;
            dep.disp_scheduled = date_fns_tz.formatInTimeZone(dep.scheduled_departure_utc, 'Australia/Melbourne', 'h:mm')
            dep.disp_ttd = dep.ttd <= 0 ? "NOW" : dep.ttd;

            let via = describeVia(pattern.departures, ptvstatic_keyMetroStations);
            if (via === "via Flinders St" && dep.disp_destination === "FLINDERS ST") {
                via = "";   // Already shown as the destination
            }
            dep.disp_detail = describePattern(pattern.departures, stop => getStopName(stop, pattern), via);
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


// Only the railway stations, with just their names
app.get('/api/ptv/stations/vline', (cReq, cRes) => {
    cRes.json(ptvstatic_vlinestations
        .filter(stop => / Railway$/.test(stop.name))   // " Station" is already removed
        .map(stop => ({ id: stop.id, name: stop.name.replace(/ Railway$/, "") })));
});


const VLINE_LOOKAHEAD_MS = 6 * 60 * 60 * 1000;
const VLINE_DIRECTION_UP = 1;   // Towards Melbourne, on every route that goes there. Down has a different ID for each route

// The next V/Line train, or false if there isn't one in the next 6 hours. Add ?countdown=true to include the minutes.
// PTV doesn't give platforms for V/Line, so the filter is "all", "up" (towards Melbourne) or "down"
app.get('/api/ptv/nextdeparture/vline/:stopid/:filter', (cReq, cRes) => {

    async function getDeparture() {
        const stopId = Number(cReq.params.stopid);
        const countdown = cReq.query.countdown === "true";
        if (!stopId) {
            throw new Error("no station selected");
        }

        const ptvdata = await getCachedData(`departures/route_type/3/stop/${stopId}?look_backwards=false&max_results=10`);
        const getTTD = dep => Math.round((Date.parse(dep.scheduled_departure_utc) - Date.now()) / 60000);

        const times = _(ptvdata.departures)
            // Only trains (VTR), not coaches (VCH), and not the ones that only drop off here (DOO)
            .filter(dep => /VTR/.test(dep.flags) && !/DOO/.test(dep.flags))
            .filter(dep => cReq.params.filter === "all"
                || (cReq.params.filter === "up") === (dep.direction_id === VLINE_DIRECTION_UP))
            .filter(dep => getTTD(dep) >= 0 && Date.parse(dep.scheduled_departure_utc) - Date.now() <= VLINE_LOOKAHEAD_MS)
            .groupBy('scheduled_departure_utc')
            .toPairs().sortBy(0).map(1)
            .value();

        for (const deps of times) {
            const trains = await Promise.all(deps.map(async dep => {
                // Run numbers are reused on other days, so PTV needs the time too
                const pattern = await getCachedData(`pattern/run/${dep.run_ref}/route_type/3?include_skipped_stops=true&expand=Stop&date_utc=${dep.scheduled_departure_utc}`);
                const all = _.sortBy(pattern.departures, 'departure_sequence');
                const startIndex = _.findIndex(all, _.pick(dep, ['stop_id', 'scheduled_departure_utc']));
                return { pattern, stops: startIndex < 0 ? [] : tidyVlineStops(all.slice(startIndex), pattern.stops) };
            }));

            // The same train can be listed once for each route it's on, some with only part of its trip.
            // The one with the most stops is the most complete
            const { pattern, stops } = _.maxBy(trains, train => train.stops.length);
            if (stops.length < 2) {
                continue;   // Ends here
            }

            const dep = { ...stops[0], ttd: getTTD(stops[0]) };
            dep.disp_destination = getStopName(_.last(stops), pattern);
            if (countdown && dep.disp_destination === "Southern Cross") {
                dep.disp_destination = "Sthn Cross";   // The full name doesn't leave enough room for the minutes
            }
            dep.disp_scheduled = date_fns_tz.formatInTimeZone(dep.scheduled_departure_utc, 'Australia/Melbourne', 'h:mm');
            dep.disp_ttd = !countdown ? "" : dep.ttd <= 0 ? "NOW" : dep.ttd;
            dep.disp_detail = describePattern(stops, stop => getStopName(stop, pattern));
            return dep;
        }

        return false;
    }

    getDeparture().then(dep => {
        cRes.json(dep);
    }).catch(e => {
        console.error(`pid-serve: Failed to get next V/Line departure: ${e.message}`);
        cRes.status(502).json({ error: "Failed to get next departure" });
    })
});


const SMARTBUS_TYPES = { 0: "train", 1: "tram", 2: "bus" };   // PTV's route types
const SMARTBUS_MAX_MINS = 99;
const SMARTBUS_LINES = 2;

const isPTVNotFound = e => e.response?.status === 400 || e.response?.status === 404;

// Search for train stations, tram stops and bus stops, by name or PTV stop ID
app.get('/api/ptv/stops/search', (cReq, cRes) => {

    async function search() {
        // PTV doesn't accept "/" or "&", which are in some stop names. Search for what's before them
        const query = String(cReq.query.q || "").split(/[/&]/)[0].replace(/[^\w\s'#.()-]/g, " ").trim();
        let stops = [];
        if (/^\d+$/.test(query)) {
            // An ID can be used by more than one type of stop
            stops = _.compact(await Promise.all(_.keys(SMARTBUS_TYPES).map(async type => {
                try {
                    return (await getCachedData(`stops/${query}/route_type/${type}`)).stop;
                } catch (e) {
                    if (isPTVNotFound(e)) {
                        return null;
                    }
                    throw e;
                }
            })));
        } else if (query.length >= 3) {   // PTV needs at least 3 characters
            stops = (await getCachedData(`search/${encodeURIComponent(query)}?route_types=0&route_types=1&route_types=2&include_outlets=false`)).stops;
        }

        return stops.slice(0, 100).map(stop => {
            const type = SMARTBUS_TYPES[stop.route_type];
            const name = stop.stop_name.trim();
            const suburb = stop.stop_suburb ? `, ${stop.stop_suburb}` : "";
            return {
                type: stop.route_type,
                id: stop.stop_id,
                name: type === "train" ? name : `${name}${suburb} (${type} stop ${stop.stop_id})`
            };
        });
    }

    search().then(stops => {
        cRes.json(stops);
    }).catch(e => {
        console.error(`pid-serve: Stop search failed: ${e.message}`);
        cRes.status(502).json({ error: "Stop search failed" });
    });
});

// Identifies a direction at a stop. Trains use the direction alone, so that "City" covers every line
const getDirectionKey = (type, route, directionId) => `${type === 0 ? "" : route?.route_number}:${directionId}`;

// PTV also has routes such as "811-812 combined", which repeat the services of the separate routes
const isCombinedRoute = route => /combined/i.test(route?.route_number);

// The directions that can be chosen for a stop
app.get('/api/ptv/stops/:type/:stopid/directions', (cReq, cRes) => {

    async function getDirections() {
        const type = Number(cReq.params.type);
        const stopId = Number(cReq.params.stopid);
        const { routes } = (await getCachedData(`stops/${stopId}/route_type/${type}`)).stop;
        const directions = _.flatten(await Promise.all(_.reject(routes, isCombinedRoute).map(async route =>
            (await getCachedData(`directions/route/${route.route_id}`)).directions
                .filter(direction => direction.route_type === type)
                .map(direction => ({
                    key: getDirectionKey(type, route, direction.direction_id),
                    name: (route.route_number ? `${route.route_number} to ` : "") + direction.direction_name.trim()
                })))));
        let available = _.uniqBy(directions, 'key');

        // Most bus and tram stops are only served in one direction, so leave out the others
        if (type !== 0) {
            const next = await getCachedData(`departures/route_type/${type}/stop/${stopId}?look_backwards=false&max_results=1&expand=Route`);
            const served = next.departures.map(dep => getDirectionKey(type, next.routes[dep.route_id], dep.direction_id));
            if (served.length > 0) {
                available = available.filter(direction => served.includes(direction.key));
            }
        }
        return available.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    }

    getDirections().then(directions => {
        cRes.json(directions);
    }).catch(e => {
        console.error(`pid-serve: Failed to get directions: ${e.message}`);
        cRes.status(502).json({ error: "Failed to get directions" });
    });
});

// The next two services from a stop, laid out for the sign. ?directions= is a comma-separated list of direction keys, or empty for all
app.get('/api/ptv/nextdepartures/smartbus/:type/:stopid', (cReq, cRes) => {

    async function getServices() {
        const type = Number(cReq.params.type);
        const stopId = Number(cReq.params.stopid);
        if (!SMARTBUS_TYPES[type] || !stopId) {
            throw new Error("no stop selected");
        }
        const directions = _.compact(String(cReq.query.directions || "").split(","));

        const ptvdata = (await ptv.get(`departures/route_type/${type}/stop/${stopId}?look_backwards=false&max_results=10&expand=Run&expand=Route`)).data;
        const departures = _(ptvdata.departures)
            .map(dep => {
                // Live time if there is one. For trains, the proxy has already worked out the minutes
                const due = Date.parse(dep.estimated_departure_utc || dep.scheduled_departure_utc);
                return { ...dep, ttd: dep.ttd ?? Math.round((due - Date.now()) / 60000) };
            })
            .filter(dep => dep.ttd >= 0 && dep.ttd <= SMARTBUS_MAX_MINS)
            .filter(dep => !/DOO/.test(dep.flags))   // Only drops off here
            .filter(dep => !isCombinedRoute(ptvdata.routes[dep.route_id]))
            .filter(dep => ptvdata.runs[dep.run_ref]?.status !== "cancelled")
            .filter(dep => directions.length === 0
                || directions.includes(getDirectionKey(type, ptvdata.routes[dep.route_id], dep.direction_id)))
            .sortBy(['ttd', 'scheduled_departure_utc'])
            .value();

        const services = [];
        for (const dep of departures) {
            const run = ptvdata.runs[dep.run_ref];
            const service = {
                time: date_fns_tz.formatInTimeZone(dep.scheduled_departure_utc, 'Australia/Melbourne', 'h:mm'),
                mins: dep.ttd === 0 ? "NOW" : dep.ttd
            };

            if (type === 0) {
                const { destination, pattern } = await getMetroTrain(dep);
                if (pattern.departures.length < 2) {
                    continue;   // Ends here
                }
                service.destination = _.startCase(_.toLower(destination));
                service.platform = dep.platform_number;
                // One skipped station isn't enough to be an express, the same as on the Metro PID
                service.express = _.sumBy(_.initial(pattern.departures), stop => stop.skipped_stops?.length || 0) > 1;
            } else {
                if (!run || run.final_stop_id === stopId) {
                    continue;   // Ends here
                }
                service.destination = run.destination_name;
                service.route = (ptvdata.routes[dep.route_id]?.route_number || "").split("-")[0];   // Some are like "600-601-602"
                service.accessible = /WCA/.test(dep.flags);
            }

            services.push(service);
            if (services.length === SMARTBUS_LINES) {
                break;
            }
        }
        return layoutServices(services);
    }

    getServices().then(services => {
        cRes.json(services);
    }).catch(e => {
        console.error(`pid-serve: Failed to get next services: ${e.message}`);
        cRes.status(502).json({ error: "Failed to get next services" });
    });
});


// Run a clip request, and pass on errors that the user can fix
async function handleClips(cRes, action) {
    try {
        cRes.json(await action() ?? "done");
    } catch (e) {
        if (e instanceof clips.ClipError) {
            cRes.status(400).json({ error: e.message });
        } else {
            console.error(`pid-serve: Clip request failed: ${e.message}`);
            cRes.status(500).json({ error: "Something went wrong with this clip" });
        }
    }
}

app.get('/api/clips', (cReq, cRes) => handleClips(cRes, () =>
    clips.listClips().map(name => ({ name, settings: clips.getSettings(name) }))));

// The frames to show. Uses the clip's saved settings, or the ones in the query to preview them
app.get('/api/clips/:name/frames', (cReq, cRes) => handleClips(cRes, () =>
    clips.getFrames(cReq.params.name, _.isEmpty(cReq.query) ? null : cReq.query)));

app.put('/api/clips/:name/settings', (cReq, cRes) => handleClips(cRes, () =>
    clips.setSettings(cReq.params.name, cReq.body)));

app.put('/api/clips/:name', express.raw({ type: () => true, limit: '100mb' }), (cReq, cRes) => handleClips(cRes, () =>
    clips.addClip(cReq.params.name, cReq.body)));

app.delete('/api/clips/:name', (cReq, cRes) => handleClips(cRes, () =>
    clips.deleteClip(cReq.params.name)));


app.get('/api/airports', (cReq, cRes) => { cRes.json(airportFid.listAirports()) });
app.get('/api/airports/:icao/terminals', (cReq, cRes) => { cRes.json(airportFid.listTerminals(cReq.params.icao)) });

app.get('/api/airports/usage', (cReq, cRes) => {
    try {
        cRes.json(airportFid.getUsage());
    } catch (e) {
        console.error(`pid-serve: Failed to get AeroAPI usage: ${e.message}`);
        cRes.status(500).json({ error: "Failed to get AeroAPI usage" });
    }
});

// The pages for the Airport FID to go through, one for each flight
app.get('/api/airports/:icao/departures', (cReq, cRes) => {
    airportFid.getPages(cReq.params.icao, cReq.query.terminal, cReq.query.count).then(pages => {
        cRes.json(pages);
    }).catch(e => {
        console.error(`pid-serve: Failed to get airport departures: ${e.message}`);
        cRes.status(500).json({ error: "Failed to get airport departures" });
    });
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