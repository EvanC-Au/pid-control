const express = require('express')
const app = express()
const port = 3000
const { fonts, renderPixels, renderImage } = require('js-pixel-fonts');
const mptg = require('./mptg.json');
const modes = require('./modes.json');
const prideMessages  = require('./pride.json');

app.use(express.static('public'))
app.get('/text/*', (req, res) => {
    res.set('Content-Type', 'image/x-png')
    renderImage(req.params[0], mptg, {
        background: [0, 0, 0, 255],
        foreground: [255, 255, 255],
        scale: 1
    }).pipe(res);
})

app.listen(port, () => {
    console.log(`Example app listening on port ${port}`)
})