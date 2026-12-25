**PID Controller**

*Custom controller for late 1990s to late 2010s era Melbourne railway station Passenger Information Displays.*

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
        n6["`**pid-teensy**<br>Controls LED drivers on PID hardware<br>*Adruino/PlatformIO/C++*`"]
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

The Pi needs Node.js 24.

Create `pid-serve/config.json` from `config.example.json`. The Airport FID needs a key for [FlightAware's AeroAPI](https://www.flightaware.com/commercial/aeroapi/); the Personal tier has US$5 of free use a month, and pid-serve stops at US$4.50.

Then run this. Run it again whenever there's an update:

```bash
bash ~/pid-control/update.sh
```

It pulls the latest code, installs any changed dependencies, builds the UI, and restarts pid-serve if it's running as a service. The UI is then at `http://<IP address on the sign>`.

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
