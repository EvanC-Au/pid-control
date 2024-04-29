const { SerialPort } = require('serialport')

const serialCtrl = new SerialPort({ path: '/dev/ttyS0', baudRate: 115200 });

while (1) {
    serialCtrl.write("B0");
}