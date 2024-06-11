console.log("PID Controller starting...");
console.log("");

const { spawn } = require('child_process');
const express = require('express')
const app = express()
var expressWs = require('express-ws')(app);
const port = 3000
const { fonts, renderPixels, renderImage } = require('js-pixel-fonts');
const mptg = require('./mptg.json');
const modes = require('./modes.json');
const prideMessages = require('./pride.json');
var _ = require('lodash');
const { kill } = require('process');

var state = {
    'linked': true,
    'sideA': {
        'mode': 'blank',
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
        spawnChromium(spawn(cmdChromium, optChromium));
    });

    killChromium = function () { chromium.kill() };
}
spawnChromium(spawn(cmdChromium, optChromium));


app.use(express.json());
app.use(express.static('public'))
app.use('/lib/lodash', express.static('node_modules/lodash'))


app.ws('/api/state', function (ws, req) {
});
var stateWSServ = expressWs.getWss('/wsstate');

app.get('/text/*', (req, res) => {
    res.set('Content-Type', 'image/x-png')
    renderImage(req.params[0], mptg, {
        background: [0, 0, 0, 255],
        foreground: [255, 255, 255],
        scale: 1
    }).pipe(res);
})

app.get('/api/modes', (req, res) => { res.json(modes) });
app.get('/api/pride', (req, res) => { res.json(prideMessages) });
app.get('/api/state', (req, res) => { res.json(state) });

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

function updateState() {
    stateWSServ.clients.forEach(function (client) {
        client.send(JSON.stringify(state))
    });
}


app.listen(port, () => {
    console.log(`pid-serve: Server running on port ${port}`)
})



const pidOutput = spawn('../pid-output/output');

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
});

const chromium = spawn('chromium-browser',
    ['--kiosk',
        '--disable=gpu',
        '--display=:0',
        '--enable-logging=stderr',
        'http://localhost:3000/display/']);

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
}); 