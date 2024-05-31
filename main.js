const express = require('express')
const app = express()
var expressWs = require('express-ws')(app);
const port = 3000
const { fonts, renderPixels, renderImage } = require('js-pixel-fonts');
const mptg = require('./mptg.json');
const modes = require('./modes.json');
const prideMessages = require('./pride.json');
var _ = require('lodash');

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

app.use(express.json());
app.use(express.static('public'))
app.use('/lib/lodash',express.static('node_modules/lodash'))


app.ws('/api/state', function(ws, req) {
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
    console.log(req.body);
    let newState = {...state, ...req.body};
    console.log("State", state);
    console.log("NewState", newState);
    if (!(_.isEqual(state, newState))) {
        state = newState;
        updateState();
        console.log(state);
    } else {
        console.log("Same");
    }
    res.json(state);
});

function updateState() {
    stateWSServ.clients.forEach(function (client) {
        client.send(JSON.stringify(state))
      });
}


app.listen(port, () => {
    console.log(`PID Controller server running on port ${port}`)
})