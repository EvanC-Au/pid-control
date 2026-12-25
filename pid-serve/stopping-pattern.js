// Works out the wording of a train's stopping pattern, following the real signs

const _ = require('lodash');

// Up to this many skipped stations is a "Limited Express", more is an "Express"
const LIMITED_EXPRESS_MAX = 5;

// Whether a whole run just goes from Flinders St around the loop and back.
// departures: all of the run's stops. stations: the IDs of the key stations.
function isCityCircle(departures, stations) {
    const { fss, sss, fgs, mce, par } = stations;
    const stops = _.map(departures, 'stop_id');
    return _.head(stops) === fss && _.last(stops) === fss
        && _.intersection(stops, [fgs, mce, par]).length > 0
        && _.difference(stops, [fss, sss, fgs, mce, par]).length === 0;
}

// Where the train goes via, if the sign should say so.
// departures: the stops from this station onwards. stations: the IDs of the key stations.
function describeVia(departures, stations) {
    const here = departures[0]?.stop_id;
    const last = _.last(departures)?.stop_id;
    const between = _.map(departures.slice(1, -1), 'stop_id');
    const { fss, sss, fgs, mce, par } = stations;

    // Trains also run direct between Flinders St and Southern Cross, so that alone doesn't count as the loop
    if (here === fss && last !== fss && _.intersection(between, [fgs, mce, par]).length > 0) {
        return "via City Loop";
    }
    if (_.includes([sss, fgs, mce, par], here) && last !== fss && _.includes(between, fss)) {
        return "via Flinders St";
    }
    return "";
}

// departures: the stops from this station onwards, each with the stations skipped after it (skipped_stops)
// getName: gives the name to show for a stop
// via: optional, e.g. "via City Loop"
// A line break in the result starts the next part on a new screen
function describePattern(departures, getName, via = "") {
    // Each pair of consecutive stops, and the stations skipped between them
    const legs = _.initial(departures).map((stop, i) => ({
        from: stop,
        to: departures[i + 1],
        skipped: stop.skipped_stops || []
    }));
    const skipped = _.flatMap(legs, 'skipped');
    // "Stops All Stations" fits on the sign, so the via gets its own screen. Anything longer is
    // already scrolling, so the via follows straight on.
    const withVia = (text, separator = " ") => via ? `${text}${separator}${via}` : text;

    if (skipped.length === 0) {
        // Nothing to say if the next stop is the last
        return legs.length <= 1 ? "" : withVia("Stops All Stations", "\n");
    }
    if (skipped.length === 1 && legs.length > 1) {
        return withVia(`Stops all stations except ${getName(skipped[0])}`);
    }

    const expressLegs = legs.filter(leg => leg.skipped.length > 0);
    const segments = [];

    if (expressLegs[0] !== legs[0]) {
        segments.push(`stops all stations to ${getName(expressLegs[0].from)}`);
    }
    // e.g. "runs express from A to C, F to M, O to Z". Any stops in between aren't mentioned
    segments.push("runs express from " + expressLegs.map(leg => `${getName(leg.from)} to ${getName(leg.to)}`).join(", "));
    if (_.last(expressLegs) !== _.last(legs)) {
        segments.push(`then stops all stations to ${getName(_.last(legs).to)}`);
    }

    const headline = skipped.length <= LIMITED_EXPRESS_MAX ? "Limited Express" : "Express";
    return withVia(`${headline}\n${_.upperFirst(segments.join(", "))}`);
}

// Rough distance between two stops; only good for comparing with others
function distance(a, b) {
    const scale = Math.cos(a.stop_latitude * Math.PI / 180);
    return Math.hypot(a.stop_latitude - b.stop_latitude, (a.stop_longitude - b.stop_longitude) * scale);
}

// Tidy up the stops of a V/Line train so that describePattern can be used on them.
// locations: the pattern's stops by ID, with their latitude and longitude
function tidyVlineStops(departures, locations) {
    const stops = [];
    const misplaced = [];
    departures.forEach(stop => {
        // The skipped stops include coach stops, e.g. "Ballan Station/Atkinson St"
        const skipped = _.filter(stop.skipped_stops, skip => / Railway Station\s*$/.test(skip.stop_name));
        const previous = _.last(stops);
        if (previous?.stop_id === stop.stop_id) {
            // Trains that wait at a station can be listed as stopping there twice. Keep the later time.
            // Any stations "skipped" between the two are really ones from further along the line
            misplaced.push(...previous.skipped_stops.map(skip => ({ skip, after: stops.length - 1 })));
            stops[stops.length - 1] = { ...stop, skipped_stops: skipped };
        } else {
            stops.push({ ...stop, skipped_stops: skipped });
        }
    });

    // Put each misplaced station between the two stops where it's the least out of the way
    misplaced.forEach(({ skip, after }) => {
        const detour = i => {
            const from = locations[stops[i].stop_id];
            const to = locations[stops[i + 1].stop_id];
            return distance(from, skip) + distance(skip, to) - distance(from, to);
        };
        const best = _.minBy(_.range(after, stops.length - 1), detour);
        if (best !== undefined) {
            stops[best].skipped_stops.push(skip);
        }
    });
    return stops;
}

module.exports = { tidyVlineStops, isCityCircle, describeVia, describePattern };
