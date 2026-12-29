# PID Controller

Fully custom controller for late 1990s to late 2010s era Melbourne railway station Passenger Information Displays. Suitable for PIDs missing their original controller, or as a drop-in replacement.

## What it can show

- **Metro Platform PID**, **V/Line PID** and **Smartbus PID**: the next departures from any station or stop, with live times where PTV has them
- **Airport FID**: the next flights from an airport
- **Video Clips**: animated GIFs, converted to on/off dots
- **Free Text**, **PRIDE messages**, the Pi's **IP address**, or nothing

The two sides can show the same thing or be set separately.

## Hardware

The sign has two sides, each with 120 x 14 LEDs that are either on or off. The original controller is replaced by:

- A **Raspberry Pi 4 Model B**, running 64-bit Raspberry Pi OS with an X11 desktop and Chromium. Tested on Debian 12
- A **Teensy 4.1**, which drives the sign's LED driver boards

### Circuit Design
The ***hardware*** folder contains files for the board I had made to mount everything on. 

TI SN74AHCT125N buffer ICs are used to level shift from the Teensy's 3.3V logic to 5V, and provide a suitable amount of drive power for the hungrier ICs on the LED boards.

The footprints for the power connectors will take both Molex connectors as used in the PIDs originally, simpler screw terminals, or wires can be directly soldered.

The EasyEDA project file is included - this will suit EasyEDA Pro and can easily be imported into KiCad if that's your preferred platform. Gerber files are also included but I take no responsibility if they don't come out right.

### Operation

The Pi sends about 33 frames a second to the Teensy over a serial link at 1,000,000 baud, from `/dev/ttyAMA3` to `Serial2` on the Teensy. Each frame is 420 bytes, one bit for each LED. The Teensy lights one row in seven at a time, for 200 µs each.

| Raspberry Pi | Teensy 4.1 |
|---|---|
| GPIO 4 (physical pin 7), `TXD3` | Pin 7, `RX2` |
| GPIO 12 (physical pin 32), `TXD5` | Pin 28, `RX7` |
| Any ground pin | `GND` |

The second one, `/dev/ttyAMA5` to `Serial7`, is for setting the brightness.

To turn on both serial ports, add this to `/boot/firmware/config.txt` on the Pi, then restart it:

```ini
dtoverlay=uart3
dtoverlay=uart5
```

The Teensy connects to the sign's original LED driver boards like this:

| Teensy pin | Signal |
|---|---|
| 23 | Row data clock |
| 22 | Row data strobe (latch) |
| 21, 20 | Row data for side A, top and bottom lines |
| 19, 18 | Row data for side B, top and bottom lines |
| 17, 16, 15 | Row select, bits 0 to 2 |
| 14 | LED enable (active low). PWM sets the brightness |

To program the Teensy, open `pid-teensy` in [PlatformIO](https://platformio.org/) and upload it.

### Hardware flowchart
```mermaid
---
config:
  layout: hola
---
flowchart TB
 subgraph s1["Google Cloud"]
        n2["`**apiproxy**<br>Proxies and authenticates API requests to PTV API<br>*Node JS on cloud*`"]
  end
 subgraph s2["Raspberry Pi"]
        n5["`**pid-serve**<br>Web server, manages controller state, runs pid-output and Chromium<br>*NodeJS/Express*`"]
        n1["`**pid-ui**<br>End-user web interface<br>*Vite/Vue/Vuetify*`"]
        n7["`**pid-output**<br>Writes top-left of X11 screen buffer out to Teensy<br>*Go/binary*`"]
        n8["`**Chromium**</b>**<br>Displays output HTML5, managed by pid-serve`"]
  end
 subgraph s3["Teensy"]
        n6["`**pid-teensy**<br>Controls LED drivers on PID hardware<br>*Arduino/PlatformIO/C++*`"]
  end
    n7 -- Bitmap over Serial --> n6
    n5 <-- RESTful JSON --> n2
    n1 <-- RESTful JSON --> n5
    n8 -. X11 .-> n7
    n5 <-- HTTP --> n8

    n2@{ shape: rect}
    n1@{ shape: rect}
    n7@{ shape: rect}
    n8@{ shape: hex}
```

## Setting up and updating the Pi

> [!WARNING]
> The web interface has no login. Anyone on the same network can change the sign and the Pi's Wi-Fi, or restart or shut down the Pi. Only use it on a network you trust, and never open it to the internet.

You'll need:

- Node.js 24
- [apiproxy](https://github.com/EvanC-Au/apiproxy) running somewhere, with your own PTV API key, for the train, tram and bus modes

Get the code:

```bash
git clone https://github.com/EvanC-Au/pid-control.git ~/pid-control
```

Create `pid-serve/config.json` from `config.example.json`, with the address and login for your apiproxy. The Airport FID needs a key for [FlightAware's AeroAPI](https://www.flightaware.com/commercial/aeroapi/); the Personal tier has US$5 of free use a month, and pid-serve stops at US$4.50.

Then run this. Run it again whenever there's an update:

```bash
bash ~/pid-control/update.sh
```

It pulls the latest code, installs any changed dependencies, builds the UI, and restarts pid-serve if it's running as a service. The UI is then at `http://<IP address on the sign>`.

To move the sign to another Wi-Fi network, connect it by Ethernet and choose Wi-Fi from the settings menu in the UI. This needs NetworkManager, which Raspberry Pi OS uses since Debian 12.

## Starting at boot

pid-serve runs on the Pi as a systemd service, and starts pid-output and Chromium itself. The Pi needs to log in to an X11 desktop automatically.

Once the Pi is set up as above, run this once:

```bash
bash ~/pid-control/pid-serve/install-service.sh
```

| | |
|---|---|
| View live logs | `journalctl -u pid-serve -f` |
| Restart | `sudo systemctl restart pid-serve` |
| Stop, e.g. to run `node main.js` by hand | `sudo systemctl stop pid-serve` |
| Don't start at boot | `sudo systemctl disable pid-serve` |

## Changing pid-output

The repository includes pid-output already built for the Pi. After changing it, build it again with Go:

```bash
cd pid-output
GOOS=linux GOARCH=arm64 go build -o output
```

## Credits

- The font is by [Melbourne's Public Transport Gallery](https://melbournesptgallery.weebly.com/fonts.html), with a few symbols added
- Train, tram and bus data: Source: Licensed from Public Transport Victoria under a [Creative Commons Attribution 4.0 International Licence](https://creativecommons.org/licenses/by/4.0/)
- Flight data is from [FlightAware](https://www.flightaware.com/)'s AeroAPI
- Airport names are based on [OurAirports](https://ourairports.com/data/) and [Wikidata](https://www.wikidata.org/)

This is a hobby project. It isn't connected to or endorsed by Public Transport Victoria, Metro Trains, V/Line, FlightAware or any airport.

## Licence

The code is under the [MIT licence](LICENSE). The font isn't covered by it: that belongs to Melbourne's Public Transport Gallery.
