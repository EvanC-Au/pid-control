console.log("PID Controller starting...");
console.log("");

const { spawn, exec } = require('child_process');
const express = require('express')
const axios = require('axios').default;
const app = express()
var expressWs = require('express-ws')(app);
const port = 3000
const { fonts, renderPixels, renderImage } = require('js-pixel-fonts');
const mptg = require('./mptg.json');
const modes = require('./modes.json');
const prideMessages = require('./pride.json');
const stationNameReplacements = require('./station-replacements.json');
var _ = require('lodash');
const { kill } = require('process');
var ip = require('ip');
const date_fns = require('date-fns');
const date_fns_tz = require('date-fns-tz');

const ptv = axios.create({
    baseURL: "https://apiproxy-704718478359.us-central1.run.app/ptv/v3/",
    auth: {
        username: "dev",
        password: "044483e7-e366-40aa-a9b8-caf5cb6e6997"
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

app.listen(port, () => {
    console.log(`pid-serve: Server running on port ${port}`)
})


const cmdPidOutput = '../pid-output/output';
const cmdChromium = 'chromium-browser';
const optChromium = ['--kiosk',
    '--disable=gpu',
    '--display=:0',
    '--enable-logging=stderr',
    'http://localhost:3000/display/']

var killPidOutput = function () { };
const spawnPidOutput = pidOutput => {
    pidOutput.on('error', (err) => {
        console.error('Failed to start pid-output', err);
    });

    pidOutput.stdout.on('data', (data) => {
        console.log(`pid-output: ${data}`);
    });

    pidOutput.stderr.on('data', (data) => {
        console.error(`pid-output: ${data}`);
    });

    pidOutput.on('close', (code) => {
        console.log(`pid-output process exited with code ${code}`);
        spawnPidOutput(spawn(cmdPidOutput));
    });

    killPidOutput = function () { pidOutput.kill() };
}
spawnPidOutput(spawn(cmdPidOutput));

function cleanChromium(cb) {
    exec('rm -r ~/.config/chromium/', () => cb);
}

var killChromium = function () { };
const spawnChromium = chromium => {

    chromium.on('error', (err) => {
        console.error('Failed to start Chromium', err);
    });

    chromium.stdout.on('data', (data) => {
        console.log(`Chromium: ${data}`);
    });

    chromium.stderr.on('data', (data) => {
        if (data.includes("CONSOLE") || data.includes("Chrome version")) {
            console.log(`Chromium: ${data}`);
        }

    });

    chromium.on('close', (code) => {
        console.log(`Chromium exited with code ${code}`);
        if (!shuttingDown) {
            cleanChromium(spawnChromium(spawn(cmdChromium, optChromium)));
        }
    });

    killChromium = function () { chromium.kill() };
}
cleanChromium(spawnChromium(spawn(cmdChromium, optChromium)));


var ptvstatic_metrostations = [];
var ptvstatic_vlinestations = [];
var ptvstatic_keyMetroStations = {};

async function getMetroStations() {
    const stations = [];
    try {
        const routes = await ptv.get("routes?route_types=0");


        await Promise.all(routes.data.routes.map(async (route) => {
            routeStops = await ptv.get(`stops/route/${route.route_id}/route_type/0`)
            routeStops.data.stops.forEach(function (thisStop) {
                stations.push({ id: thisStop.stop_id, name: thisStop.stop_name.replace(/ Station$/, "") });
            })
        }))
    } catch (e) {
        console.error(e);
    }
    return _.sortedUniqBy(_.sortBy(stations, ['name']), 'id');
}

getMetroStations().then(stations => {
    ptvstatic_metrostations = stations;
    ptvstatic_keyMetroStations.fss = _.find(ptvstatic_metrostations, { "name": "Flinders Street" }).id;
    ptvstatic_keyMetroStations.mce = _.find(ptvstatic_metrostations, { "name": "Melbourne Central" }).id;
    ptvstatic_keyMetroStations.sss = _.find(ptvstatic_metrostations, { "name": "Southern Cross" }).id;
    ptvstatic_keyMetroStations.thl = _.find(ptvstatic_metrostations, { "name": "Town Hall" }).id;
})



async function getVlineStations() {
    const routes = await ptv.get("routes?route_types=3");
    const stations = [];

    await Promise.all(routes.data.routes.map(async (route) => {
        routeStops = await ptv.get(`stops/route/${route.route_id}/route_type/3`)
        routeStops.data.stops.forEach(function (thisStop) {
            stations.push({ id: thisStop.stop_id, name: thisStop.stop_name.replace(/ Station$/, "") });
        })
    }))

    return _.sortedUniqBy(_.sortBy(stations, ['name']), 'id');
}

getVlineStations().then(stations => {
    ptvstatic_vlinestations = stations;
})


app.use(express.json());
app.use(express.static('public'))
app.use('/lib/lodash', express.static('node_modules/lodash'))
app.use('/lib/anime', express.static('node_modules/animejs/lib'))


app.ws('/api/state', function (ws, req) {
});
var stateWSServ = expressWs.getWss('/wsstate');

app.get('/text/*', (req, res) => {
    let text = " ";
    if (req.params[0] != "" && req.params[0] != undefined) {
        text = req.params[0]
    }
    res.set('Content-Type', 'image/x-png')
    renderImage(text, mptg, {
        background: [0, 0, 0, 255],
        foreground: [255, 255, 255],
        scale: 1
    }).pipe(res);
})

app.get('/api/modes', (req, res) => { res.json(modes) });
app.get('/api/pride', (req, res) => { res.json(prideMessages) });
app.get('/api/state', (req, res) => { res.json(state) });

app.get('/api/data/ip', (req, res) => { res.json(ip.address()) });

app.put('/api/state', (req, res) => {
    let newState = { ...state, ...req.body };
    if (!(_.isEqual(state, newState))) {
        state = newState;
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
        // TODO: Make this much more efficient for busy stations
        // Also super slow early in the day
        // Maybe we need to do some pre-processing on the proxy
        const ptvdata = (await ptv.get(`departures/route_type/0/stop/${cReq.params.stopid}?expand=All`)).data;

        const sortOrder = [
            "ttd",
            "scheduled_departure_utc",
            "platform_number"
        ]


        let departures = _(ptvdata.departures).map(thisDep => {
            if (thisDep.estimated_departure_utc == null) {
                thisDep.estimated_departure_utc = thisDep.scheduled_departure_utc;
            }
            if (thisDep.at_platform) {
                thisDep.ttd = 0;
            } else {
                thisDep.ttd = date_fns.differenceInMinutes(thisDep.estimated_departure_utc,
                    Date.now(),
                    { roundingMethod: "round" });
            }
            if (thisDep.ttd >= 0 && thisDep.platform_number) {
                return thisDep;
            } else {
                return false;
            }
        }).filter(x => { return x }).sortBy(sortOrder)
            .value();

        let dep = {};


        switch (cReq.params.filter) {
            case "all":
            case "":
            case undefined:
                // Filter out departures with no platform (these must be replacement buses, eww)
                dep = _(departures).head();
                break;
            case "up":
                dep = _(departures).filter(thisDep => {
                    try {
                        if (_.toUpper(ptvdata.runs[thisDep.run_ref].vehicle_position.direction) == "INBOUND") {
                            return thisDep
                        }
                    } catch {
                        // Return nothing
                    }
                }).head();
                break;
            case "down":

                dep = _(departures).filter(thisDep => {
                    try {
                        if (_.toUpper(ptvdata.runs[thisDep.run_ref].vehicle_position.direction) == "OUTBOUND") {
                            return thisDep
                        }
                    } catch {
                        // Return nothing
                    }
                }).head();
                break;
            default:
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

            //TODO: Handle "CITY LOOP" 
            let dest = ptvdata.runs[dep.run_ref].destination_name.toUpperCase();
            let run = ptvdata.runs[dep.run_ref]; 
            
            const pattern = (await ptv.get(`pattern/run/${dep.run_ref}/route_type/0?include_skipped_stops=true&expand=Stop`)).data;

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

            if (run.express_stop_count == 0) {
                dep.disp_detail = "Stops All Stations";
            } else if (run.express_stop_count === 1) {
                dep.disp_detail = "Stops all stations except " + normaliseStopName(getSingleSkip(pattern));
            } else {  
                
            }
        }

        return dep
    }

    getDeparture().then(dep => {
        cRes.json(dep);
    })
});


app.get('/api/ptv/stations/vline', (cReq, cRes) => {
    cRes.json(ptvstatic_vlinestations);
});


function updateState() {
    stateWSServ.clients.forEach(function (client) {
        client.send(JSON.stringify(state))
    });
}