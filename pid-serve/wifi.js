// Sets up the Pi's Wi-Fi, using NetworkManager

const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const _ = require('lodash');

const PROFILE_DIR = '/etc/NetworkManager/system-connections';
const CONNECT_SECONDS = 45;

class WifiError extends Error { }   // Has a message for the user

// Run a command as root, and get its output. Anything secret has to go in input: arguments are logged, and other users can see them
function runAsRoot(args, input = "") {
    return new Promise((resolve, reject) => {
        const child = spawn('sudo', ['-n', 'env', 'LC_ALL=C', ...args]);
        let output = "", errors = "";
        const timeout = setTimeout(() => child.kill(), (CONNECT_SECONDS + 15) * 1000);
        child.stdout.on('data', data => { output += data });
        child.stderr.on('data', data => { errors += data });
        child.stdin.on('error', () => { });     // It stopped before reading it all; the exit code says why
        child.on('error', e => {
            clearTimeout(timeout);
            reject(e);
        });
        child.on('close', code => {
            clearTimeout(timeout);
            code === 0 ? resolve(output) : reject(new Error(errors.trim() || `${args[0]} exited with code ${code}`));
        });
        child.stdin.end(input);
    });
}

// nmcli -t separates fields with ":", and puts "\" before any that are part of the text
function parseTerse(output) {
    return output.split('\n').filter(Boolean).map(line =>
        [...line.matchAll(/((?:\\.|[^\\:])*)(:|$)/g)].map(match => match[1].replace(/\\(.)/g, "$1")));
}

function getSecurity(text) {
    if (!text || text === "--") {
        return 'open';
    }
    if (/802\.1X/.test(text)) {
        return 'unsupported';   // Needs a username or certificate
    }
    if (/WPA1|WPA2/.test(text)) {
        return 'wpa-psk';
    }
    return /WPA3/.test(text) ? 'sae' : 'unsupported';
}

function parseNetworks(output) {
    const networks = parseTerse(output)
        .map(([inUse, ssid, signal, security]) => ({ ssid, signal: Number(signal), security: getSecurity(security), connected: inUse === "*" }))
        .filter(({ ssid }) => ssid);
    // A network can have several access points; show the one in use, or the strongest
    return _(networks).orderBy(['connected', 'signal'], ['desc', 'desc']).uniqBy('ssid').value();
}

const escapeValue = text => text.replace(/\\/g, "\\\\").replace(/ /g, "\\s");

function makeProfile({ uuid, ssid, password, security, hidden }) {
    const lines = [
        "[connection]", `id=${escapeValue(ssid)}`, `uuid=${uuid}`, "type=wifi",
        "autoconnect=false",    // Until it's known to work
        "",
        "[wifi]", "mode=infrastructure", `ssid=${[...Buffer.from(ssid)].join(";")};`, `hidden=${Boolean(hidden)}`,
        ""
    ];
    if (security !== 'open') {
        lines.push("[wifi-security]", `key-mgmt=${security}`, `psk=${escapeValue(password)}`, "");
    }
    lines.push("[ipv4]", "method=auto", "", "[ipv6]", "method=auto", "");
    return lines.join('\n');
}

function checkDetails({ ssid, password = "", security }) {
    if (!_.isString(ssid) || !ssid || Buffer.byteLength(ssid) > 32 || /[\x00-\x1f\x7f]/.test(ssid)) {
        throw new WifiError("That isn't a valid network name");
    }
    if (!['open', 'wpa-psk', 'sae'].includes(security)) {
        throw new WifiError("That kind of network isn't supported");
    }
    if (security !== 'open') {
        if (!_.isString(password) || !password || /[^ -~]/.test(password)) {
            throw new WifiError("Enter the password, using plain letters, numbers and symbols");
        }
        if (security === 'wpa-psk' && !/^(.{8,63}|[0-9a-fA-F]{64})$/.test(password)) {
            throw new WifiError("The password has to be 8 to 63 characters long");
        }
    }
}

function explainFailure(message) {
    if (/secrets were required|no secrets|802-1x supplicant|supplicant (disconnected|failed|took)/i.test(message)) {
        return "Couldn't join. Check the password";
    }
    if (/ssid|not find|not found|not be found|no suitable|not available/i.test(message)) {
        return "Couldn't find that network. It may be out of range";
    }
    if (/ip configuration|dhcp/i.test(message)) {
        return "Joined, but the network didn't give the Pi an IP address";
    }
    return "Couldn't join that network";
}

function createWifi({ run = runAsRoot } = {}) {
    const nmcli = (...args) => run(['nmcli', ...args]);
    let job = null;     // The latest attempt to join a network: { state, ssid, error?, address? }

    async function getDevice() {
        const devices = parseTerse(await nmcli('-t', '-f', 'DEVICE,TYPE,STATE', 'device'));
        const [device] = devices.find(([, type]) => type === 'wifi') ?? [];
        if (!device) {
            throw new WifiError("This Pi doesn't have Wi-Fi");
        }
        return device;
    }

    async function listSaved() {
        const connections = parseTerse(await nmcli('-t', '-f', 'UUID,TYPE,DEVICE', 'connection', 'show'))
            .filter(([, type]) => type === '802-11-wireless');
        const saved = [];
        for (const [uuid, , device] of connections) {
            const ssid = parseTerse(await nmcli('-g', '802-11-wireless.ssid', 'connection', 'show', uuid))[0]?.[0];
            if (ssid) {
                saved.push({ uuid, ssid, connected: Boolean(device) && device !== "--" });
            }
        }
        return _.sortBy(saved, 'ssid');
    }

    async function getAddress(device) {
        const address = await nmcli('-g', 'IP4.ADDRESS', 'device', 'show', device);
        return address.split(/[/\n|]/)[0].trim() || null;
    }

    async function getStatus({ scan = false } = {}) {
        const jobNow = job && { ...job };   // From before the rest, so if it says finished, the rest is up to date
        const device = await getDevice();
        // Not while joining, as scanning can get in the way
        const rescan = scan && jobNow?.state !== 'joining' ? 'yes' : 'no';
        const networks = parseNetworks(await nmcli('-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', 'ifname', device, '--rescan', rescan));
        const saved = await listSaved();
        const connected = _.find(saved, 'connected');
        return {
            networks, saved, job: jobNow,
            current: connected ? { ssid: connected.ssid, address: await getAddress(device) } : null
        };
    }

    // Runs in the background, as the browser can lose its connection when the network changes
    function start(ssid, action) {
        if (job?.state === 'joining') {
            throw new WifiError("Already joining a network");
        }
        const thisJob = job = { state: 'joining', ssid };
        (async () => {
            const device = await getDevice();
            const previous = _.find(await listSaved(), 'connected');
            try {
                await action(device);
                thisJob.address = await getAddress(device).catch(() => null);
                thisJob.state = 'joined';
            } catch (e) {
                console.error(`pid-serve: Failed to join Wi-Fi network: ${e.message}`);
                if (previous) {
                    await nmcli('-w', String(CONNECT_SECONDS), 'connection', 'up', previous.uuid).catch(() => { });
                }
                thisJob.error = explainFailure(e.message);
                thisJob.state = 'failed';
            }
        })().catch(e => {
            console.error(`pid-serve: Failed to join Wi-Fi network: ${e.message}`);
            thisJob.error = "Something went wrong with the Wi-Fi";
            thisJob.state = 'failed';
        });
    }

    const connect = (uuid, device) => nmcli('-w', String(CONNECT_SECONDS), 'connection', 'up', uuid, 'ifname', device);

    function join({ ssid, password, security, hidden }) {
        checkDetails({ ssid, password, security });
        start(ssid, async (device) => {
            const uuid = randomUUID();
            const file = `${PROFILE_DIR}/pid-wifi-${uuid}.nmconnection`;
            try {
                await run(['sh', '-c', 'umask 077; cat > "$1"', 'sh', file], makeProfile({ uuid, ssid, password, security, hidden }));
                await nmcli('connection', 'load', file);
                await connect(uuid, device);
                await nmcli('connection', 'modify', uuid, 'connection.autoconnect', 'yes');
            } catch (e) {
                await nmcli('connection', 'delete', uuid).catch(() => { });
                await run(['rm', '-f', file]).catch(() => { });
                throw e;
            }
            // It works, so remove any older settings for the same network
            for (const old of await listSaved()) {
                if (old.ssid === ssid && old.uuid !== uuid) {
                    await nmcli('connection', 'delete', old.uuid).catch(() => { });
                }
            }
        });
    }

    async function findSaved(uuid) {
        const saved = _.find(await listSaved(), { uuid });
        if (!saved) {
            throw new WifiError("That network isn't saved any more");
        }
        return saved;
    }

    async function joinSaved(uuid) {
        const { ssid } = await findSaved(uuid);
        start(ssid, device => connect(uuid, device));
    }

    async function forget(uuid) {
        if (job?.state === 'joining') {
            throw new WifiError("Wait until it's finished joining");
        }
        await findSaved(uuid);
        await nmcli('connection', 'delete', uuid);
    }

    return { getStatus, join, joinSaved, forget };
}

module.exports = { createWifi, WifiError, parseTerse, parseNetworks, makeProfile };
