# pid-ui

The web interface for choosing what the sign shows. Built with Vue 3, Vuetify and Vite.

On the Pi, `update.sh` builds it and pid-serve serves it. To work on it with live reloading:

```bash
npm install
npm run dev
```

It's then at `http://localhost:3000`, and uses the pid-serve at the address in `vite.config.mjs`.

Each mode has a component in `src/components`, named after its ID in `pid-serve/modes.json` and listed in `Side.vue`.
