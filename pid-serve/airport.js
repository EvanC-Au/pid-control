// Gets departures from FlightAware's AeroAPI, and works out what to show on the Airport FID.
// AeroAPI is free up to US$5 a month, then charges, so this counts what it uses and stops before then

const fs = require('fs');
const path = require('path');
const _ = require('lodash');
const axios = require('axios').default;
const date_fns_tz = require('date-fns-tz');
const { renderPixels } = require('js-pixel-fonts');
const mptg = require('./mptg.json');
const airports = require('./airports.json');
const { shortenName } = require('./smartbus.js');

const MINUTE = 60 * 1000;
const PAGE_COST = 0.005;            // US$, for up to 15 flights
const MONTHLY_LIMIT = 4.50;         // US$
const REFRESH_MS = 10 * MINUTE;
const RETRY_MS = 5 * MINUTE;        // After a failed request, as those might be charged for too
const STALE_MS = 30 * MINUTE;       // Only show scheduled times when the last update is older than this
const USAGE_CHECK_MS = 60 * MINUTE;
const MAX_PAGES = 4;                // For each refresh
const MAX_PAGES_PER_MINUTE = 8;     // AeroAPI allows 10
const LOOK_BACK_MS = 180 * MINUTE;  // Flights that are running late are found by their scheduled time
const OVERDUE_MS = 15 * MINUTE;     // Some flights are never marked as departed

const SIGN_WIDTH = 120;
const GAP = 3;
const WIDE_GAP = 7;   // After the flight number and the time
const GATE_SYMBOL = "▮";  // A door, in our font

// AeroAPI can't list an airport's terminals. More are added to these as they're seen
const KNOWN_TERMINALS = {
    YMML: ["1", "2", "3", "4"],
    YSSY: ["1", "2", "3"],
    YBBN: ["D", "I"],
    YPPH: ["1", "2", "3", "4"]
};

const airportsByIcao = _.keyBy(airports, 'icao');
const airportsByIata = _.keyBy(airports, 'iata');

const textWidth = text => text ? renderPixels(text, mptg)[0].length : 0;
const time = value => value ? new Date(value).getTime() : null;
const tidyTerminal = value => String(value ?? "").trim().toUpperCase().replace(/^(TERMINAL\s*|T(?=\w))/, "");

// Only done if a destination doesn't fit, one at a time until it does. shortenName does more if that's not enough
const SHORTEN = [
    [/ Islands?$/, " Is"],
    [/ Springs$/, " Spgs"],
    [/ Crossing$/, " Xing"],
    [/^Port /, "Pt "],
    [/^Puerto /, "Pto "],
    [/^Fort /, "Ft "],
];

class LimitError extends Error { }

// The font only has plain letters
function plainText(text) {
    return text.normalize('NFD').replace(/[^ -~]/g, "").trim();
}

// Some airlines, like QantasLink, only have their three-letter code, as in "QLK2362"
function getFlightNumber({ ident, ident_iata, flight_number, codeshares_iata }) {
    return ident_iata
        || _.find(codeshares_iata, code => flight_number && code.slice(2) === flight_number)
        || ident.replace(/^QLK/, "QF");
}

function shortenDestination(name, maxWidth) {
    for (const [from, to] of SHORTEN) {
        if (textWidth(name) <= maxWidth) {
            break;
        }
        name = name.replace(from, to);
    }
    return shortenName(name, maxWidth);
}

function tidyFlight(flight) {
    const destination = flight.destination;
    return {
        id: flight.fa_flight_id,
        number: getFlightNumber(flight),
        destination: airportsByIata[destination?.code_iata]?.city
            || plainText(destination?.city || destination?.name || destination?.code || "")
            || "Unknown",
        timezone: flight.origin?.timezone || 'UTC',
        scheduled: time(flight.scheduled_out || flight.scheduled_off),
        // Only compare departure from the gate with the same, not with take-off
        estimated: flight.scheduled_out ? time(flight.estimated_out) : time(flight.estimated_off),
        departed: Boolean(flight.actual_out || flight.actual_off),
        cancelled: Boolean(flight.cancelled),
        delayed: /delayed/i.test(flight.status),
        terminal: tidyTerminal(flight.terminal_origin),
        gate: plainText(String(flight.gate_origin ?? ""))
    };
}

// The flights still to leave, in order
function upcomingFlights(flights, terminal, now) {
    const upcoming = flights.filter(flight => {
        // AeroAPI sometimes lists a flight twice, with nothing but a scheduled time for one of them
        const duplicate = !flight.estimated && !flight.cancelled && flights.some(other =>
            other.estimated && other.number === flight.number && other.destination === flight.destination
            && Math.abs(other.scheduled - flight.scheduled) < 12 * 60 * MINUTE);
        const leaves = flight.cancelled ? flight.scheduled : Math.max(flight.scheduled, flight.estimated);
        return flight.scheduled && !flight.departed && !duplicate && leaves > now - OVERDUE_MS
            && (!terminal || flight.terminal === terminal);
    });
    return _.sortBy(_.uniqBy(upcoming, 'id'), ['scheduled', 'number']);
}

function describeStatus({ scheduled, estimated, cancelled, delayed, timezone }) {
    if (cancelled) {
        return "Cancelled";
    }
    if (estimated && Math.abs(estimated - scheduled) >= 5 * MINUTE) {
        return `Est ${date_fns_tz.formatInTimeZone(estimated, timezone, 'HH:mm')}`;
    }
    if (delayed) {
        return "Delayed";
    }
    return estimated ? "On time" : "Scheduled";
}

// Returns the pieces of both lines: { text, left }, with left in pixels
function layoutFlight(flight, scheduleOnly) {
    const { number, destination, timezone, scheduled, cancelled, gate } = flight;
    const destLeft = textWidth(number) + WIDE_GAP;
    const scheduledText = date_fns_tz.formatInTimeZone(scheduled, timezone, 'HH:mm');
    const top = [
        { text: number, left: 0 },
        { text: shortenDestination(destination, SIGN_WIDTH - destLeft), left: destLeft }
    ];
    const bottom = [{ text: scheduledText, left: 0 }];

    if (!scheduleOnly) {
        const statusLeft = textWidth(scheduledText) + WIDE_GAP;
        const status = describeStatus(flight);
        bottom.push({ text: status, left: statusLeft });
        if (gate && !cancelled) {
            const room = SIGN_WIDTH - statusLeft - textWidth(status) - GAP;
            const gateLeft = SIGN_WIDTH - textWidth(gate);
            const symbolWidth = textWidth(GATE_SYMBOL) + GAP;
            if (textWidth(gate) + symbolWidth <= room) {
                bottom.push({ text: GATE_SYMBOL, left: gateLeft - symbolWidth });
            }
            if (textWidth(gate) <= room) {
                bottom.push({ text: gate, left: gateLeft });
            }
        }
    }
    return [top, bottom];
}

function messagePage(key, line1, line2) {
    return [{ key, lines: [[{ text: line1, left: 0 }], [{ text: line2, left: 0 }]] }];
}

function createAirportFid({ apiKey, baseURL = 'https://aeroapi.flightaware.com/aeroapi', usageFile = path.join(__dirname, 'aeroapi-usage.json') }) {
    const aeroapi = axios.create({ baseURL, timeout: 20000, headers: { 'x-apikey': apiKey } });
    const boards = {};          // The latest flights for each airport
    const terminalsSeen = {};
    let recentPages = [];       // When they were requested
    let usageChecked = 0;
    let queue = Promise.resolve();

    const currentMonth = () => new Date().toISOString().slice(0, 7);

    // What's been spent this month, in US$
    function getSpent() {
        if (!fs.existsSync(usageFile)) {
            return 0;
        }
        // If the file is damaged this throws, so nothing more is spent
        const usage = JSON.parse(fs.readFileSync(usageFile, 'utf8'));
        if (!_.isString(usage?.month) || !_.isFinite(usage?.spent)) {
            throw new Error("aeroapi-usage.json is damaged. Delete it to start again");
        }
        return usage.month === currentMonth() ? usage.spent : 0;
    }

    function setSpent(spent) {
        // Write to a temporary file first, so losing power midway can't damage it
        const file = fs.openSync(usageFile + '.tmp', 'w');
        try {
            fs.writeFileSync(file, JSON.stringify({ month: currentMonth(), spent: _.round(spent, 4) }));
            fs.fsyncSync(file);
        } finally {
            fs.closeSync(file);
        }
        fs.renameSync(usageFile + '.tmp', usageFile);
    }

    // Our count misses anything else that uses the same key, and FlightAware's runs behind, so use the higher one.
    // Asking is free
    async function checkUsage() {
        if (Date.now() - usageChecked < USAGE_CHECK_MS) {
            return;
        }
        usageChecked = Date.now();
        try {
            const usage = await aeroapi.get('/account/usage', { params: { start: `${currentMonth()}-01` } });
            if (usage.data.total_cost > getSpent()) {
                setSpent(usage.data.total_cost);
            }
        } catch (e) {
            console.error(`pid-serve: Failed to check AeroAPI usage: ${e.message}`);
        }
    }

    async function getPage(url, params) {
        await checkUsage();
        recentPages = recentPages.filter(at => at > Date.now() - MINUTE);
        if (recentPages.length >= MAX_PAGES_PER_MINUTE) {
            throw new Error("too many requests in the last minute");
        }
        const spent = getSpent();
        if (spent + PAGE_COST > MONTHLY_LIMIT + 1e-9) {
            throw new LimitError("this month's free AeroAPI allowance is used up");
        }
        // Count it first, so that it's never missed
        setSpent(spent + PAGE_COST);
        recentPages.push(Date.now());

        const { data } = await aeroapi.get(url, { params });
        return { flights: data.scheduled_departures.map(tidyFlight), next: data.links?.next };
    }

    async function updateBoard(icao, terminal, count) {
        const board = boards[icao] ??= { flights: [], fetchedAt: 0, retryAt: 0, satisfied: new Set() };
        if (Date.now() < board.retryAt) {
            return board;
        }
        const wanted = `${terminal}/${count}`;
        try {
            if (Date.now() - board.fetchedAt >= REFRESH_MS) {
                const start = new Date(Date.now() - LOOK_BACK_MS).toISOString().slice(0, 19) + 'Z';
                const page = await getPage(`/airports/${icao}/flights/scheduled_departures`, { type: 'Airline', max_pages: 1, start });
                Object.assign(board, page, { fetchedAt: Date.now(), pages: 1, error: null, satisfied: new Set() });
            }
            // Get more if there aren't enough. Only once until the next refresh, not each time a flight leaves
            while (!board.satisfied.has(wanted) && board.next && board.pages < MAX_PAGES
                && upcomingFlights(board.flights, terminal, Date.now()).length < count) {
                const page = await getPage(board.next);
                board.flights = board.flights.concat(page.flights);
                board.next = page.next;
                board.pages++;
            }
            board.satisfied.add(wanted);
        } catch (e) {
            // Keep showing what we have
            console.error(`pid-serve: Failed to get flights for ${icao}: ${e.message}`);
            board.error = e;
            board.retryAt = Date.now() + RETRY_MS;
        }
        terminalsSeen[icao] = _.union(terminalsSeen[icao], _.compact(_.map(board.flights, 'terminal')));
        return board;
    }

    // What to show for an airport: a list of { key, lines } to go through
    async function getPages(icao, terminalText, countText) {
        const terminal = tidyTerminal(terminalText);
        const count = _.clamp(parseInt(countText) || 5, 1, 10);
        if (!_.has(airportsByIcao, icao)) {
            return messagePage('airport', "Choose an airport", "in the settings");
        }
        if (!apiKey) {
            return messagePage('key', "No AeroAPI key", "in config.json");
        }

        // One at a time, so both sides showing the same airport doesn't request it twice
        const update = queue.then(() => updateBoard(icao, terminal, count));
        queue = update.catch(() => { });
        const board = await update;

        const now = Date.now();
        const flights = upcomingFlights(board.flights, terminal, now).slice(0, count);
        if (flights.length) {
            const scheduleOnly = now - board.fetchedAt > STALE_MS;
            return flights.map(flight => ({ key: flight.id, lines: layoutFlight(flight, scheduleOnly) }));
        }
        if (board.error instanceof LimitError) {
            return messagePage('limit', "Flight data used up", "until next month");
        }
        if (board.error) {
            return messagePage('error', "Flight information", "is unavailable");
        }
        return messagePage('none', "No departures", terminal ? `from Terminal ${terminal}` : "at this time");
    }

    return {
        getPages,
        listAirports: () => airports,
        listTerminals: icao => _.union(KNOWN_TERMINALS[icao], terminalsSeen[icao]).sort(),
        getUsage: () => ({ spent: getSpent(), limit: MONTHLY_LIMIT })
    };
}

module.exports = { createAirportFid, tidyFlight, upcomingFlights, layoutFlight, textWidth };
