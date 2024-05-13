const express = require('express')
const app = express()
const port = 3000
const { fonts, renderPixels, renderImage } = require('js-pixel-fonts');

const { QMainWindow } = require("@nodegui/nodegui");

const win = new QMainWindow();
win.show();

global.win = win; // To prevent win from being garbage collected.




