var _ = require('lodash');
const { SerialPort } = require('serialport')
const sharp = require('sharp');
var x11 = require('x11');

const serialDisplay = new SerialPort({ path: '/dev/ttyAMA3', baudRate: 1000000 })

function pushFrame(X, root) {
    X.GetImage(2, root, 300, 300, 120, 28, 0xffffffff, (err, image) => {

      let e = sharp(image.data, {
        raw: {
          width: 120,
          height: 28,
          channels: 4
        }
      });
      e.toColourspace('b-w')
        .flop()
        .raw()
        .toBuffer({ resolveWithObject: true }).then((r) => {
          let outbuf = Buffer.alloc(420);
          _.chunk(r.data, 8).forEach((val, i) => {
            outbuf[i] = (val.reduce((accumulator, current) => {
              accumulator <<= 1;
              accumulator |= (current & 1);
              return accumulator;
            }, 0));
          });
          serialDisplay.write(outbuf);
        });
    });

  }

x11.createClient(function (err, display) {
  if (!err) {
    var X = display.client;
    var root = display.screen[0].root;

    setInterval(pushFrame, 50, X, root);

    X.on('error', function (e) {
      console.log("E", e);
    });
  } else {
    console.log(err);
  }
});

