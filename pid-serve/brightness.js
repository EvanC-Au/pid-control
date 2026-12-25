// Sets the brightness of the LEDs, by sending it to the Teensy over its control serial port

const fs = require('fs');
const path = require('path');
const _ = require('lodash');
const { execFile } = require('child_process');

const DEFAULT_PERCENT = 50;     // The same as what the Teensy starts with
const MIN_PERCENT = 5;
const RESEND_MS = 5000;         // Keep sending it, in case the Teensy has restarted
const SAVE_DELAY_MS = 1000;     // Don't write to the SD card for every step while the slider moves

// Matches BAUD_SERIALC in pid-teensy
function configurePort(device) {
    return new Promise((resolve, reject) => {
        execFile('stty', ['-F', device, '115200', 'raw', '-echo', 'clocal', '-crtscts'], { timeout: 5000 },
            err => err ? reject(err) : resolve());
    });
}

function createBrightness({ device = '/dev/ttyAMA5', file = path.join(__dirname, 'brightness.json'), configure = configurePort } = {}) {
    let percent = DEFAULT_PERCENT;
    let port = null;
    let opening = false;
    let lastError = null;

    try {
        if (fs.existsSync(file)) {
            percent = tidyPercent(JSON.parse(fs.readFileSync(file, 'utf8')).percent) ?? DEFAULT_PERCENT;
        }
    } catch (e) {
        console.error(`pid-serve: Ignoring saved brightness: ${e.message}`);
    }

    function tidyPercent(value) {
        return _.isFinite(value) ? _.clamp(Math.round(value), MIN_PERCENT, 100) : null;
    }

    function failed(e) {
        if (port !== null) {
            fs.close(port, () => { });
            port = null;
        }
        // It's tried again every few seconds, so only log it when it changes
        if (e.message !== lastError) {
            lastError = e.message;
            console.error(`pid-serve: Failed to set brightness: ${e.message}`);
        }
    }

    async function send() {
        if (opening) {
            return;     // It'll be sent once the port is open
        }
        try {
            if (port === null) {
                opening = true;
                const { O_RDWR, O_NOCTTY = 0, O_NONBLOCK = 0 } = fs.constants;
                port = fs.openSync(device, O_RDWR | O_NOCTTY | O_NONBLOCK);
                await configure(device);
            }
            // "B", then the brightness from 0 to 255
            fs.writeSync(port, Buffer.from([0x42, Math.round(percent * 255 / 100)]));
            lastError = null;
        } catch (e) {
            failed(e);
        } finally {
            opening = false;
        }
    }

    const save = _.debounce(() => {
        try {
            fs.writeFileSync(file + '.tmp', JSON.stringify({ percent }), { flush: true });
            fs.renameSync(file + '.tmp', file);
        } catch (e) {
            console.error(`pid-serve: Failed to save brightness: ${e.message}`);
        }
    }, SAVE_DELAY_MS);

    const get = () => ({ percent, min: MIN_PERCENT, available: port !== null && !opening });

    // Returns false if it isn't a number
    function set(value) {
        const tidied = tidyPercent(value);
        if (tidied === null) {
            return false;
        }
        if (tidied !== percent) {
            percent = tidied;
            save();
            send();
        }
        return true;
    }

    send();
    setInterval(send, RESEND_MS).unref();

    return { get, set, flush: save.flush };
}

module.exports = { createBrightness };
