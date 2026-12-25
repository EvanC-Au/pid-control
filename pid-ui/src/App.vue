<script setup>
import { provide, ref, inject, onMounted, watchEffect} from 'vue'
import Brightness from './components/Brightness.vue'
import Wifi from './components/Wifi.vue'
import { defaults as _defaults, merge as _merge, pick as _pick } from 'lodash'

const axios = inject('axios')  // inject axios

const tab = ref("sidea");
const modes = ref();
const prideMessages = ref([0]);
const state = ref({
  'linked': true,
  'sideA': {
    'mode': 'blank',
    'data': {}
  },
  'sideB': {
    'mode': 'blank',
    'data': {}
  }
});

const wifiOpen = ref(false);
const savePending = ref(false);
const refreshPending = ref(false);

provide('modes', modes);
provide('prideMessages', prideMessages);
provide('state', state);

function loadStatics() {
  axios.get('/api/modes').then((response) => {
    modes.value = response.data;

    // Each side needs its own empty objects, or changing one side would change the other
    modes.value.forEach((mode) => {
      _defaults(state.value.sideA.data, { [mode.id]: {} });
      _defaults(state.value.sideB.data, { [mode.id]: {} });
    });

  });
  axios.get('/api/pride').then((response) => {
    prideMessages.value = response.data;;
  })


}

function getState() {
  axios.get('/api/state').then((response) => {
    state.value = _merge(state.value, response.data);
  });
}

function saveState() {
  let paths = [
    'linked',
    'sideA.mode',
    'sideA.data.' + state.value.sideA.mode
  ];

  if (!state.value.linked) {
    paths.push('sideB.mode');
    paths.push('sideB.data.' + state.value.sideB.mode);
  }
  axios.put('/api/state', _pick(state.value, paths));
}

watchEffect(() => {
  if (state.value.linked) {
    tab.value="sidea";
  }
});

onMounted(() => {
  loadStatics();
  getState();
});

</script>

<style>
  @import './assets/main.css';
</style>

<template>
  <v-app>
    <v-main>
      <v-app-bar :elevation="2" color="primary">
        <v-app-bar-title>PID Controller</v-app-bar-title>
        <v-btn icon title="Refresh" @click="getState">
          <v-badge dot color="orange" location="bottom end" v-model="refreshPending">
          <v-icon>mdi-refresh</v-icon>
          </v-badge>
        </v-btn>
        <v-btn icon title="Save" @click="saveState">
          <v-badge dot color="orange" location="bottom end" v-model="savePending">
          <v-icon>mdi-content-save</v-icon>
          </v-badge>
        </v-btn>

        <Brightness />

        <v-btn icon>
          <v-icon>mdi-cog</v-icon>
          <v-menu activator="parent">
            <v-list>
              <v-list-item @click="wifiOpen = true">
                <v-list-item-title>Wi-Fi</v-list-item-title>
              </v-list-item>
              <v-list-item>
                <v-list-item-title @click="axios.get('/api/sys/reload')">Reload Display</v-list-item-title>
              </v-list-item>
              <v-list-item>
                <v-list-item-title @click="axios.get('/api/sys/reboot')">Reboot</v-list-item-title>
              </v-list-item>
              <v-list-item>
                <v-list-item-title @click="axios.get('/api/sys/shutdown')">Shut Down</v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
        </v-btn>


      </v-app-bar>
      <Wifi v-model="wifiOpen" />
      <v-card>
        <v-tabs v-model="tab" bg-color="primary" fixed-tabs>
          <v-tab value="sidea" ref="tabA">Side A</v-tab>
          <v-checkbox false-icon="mdi-link-variant-off" true-icon="mdi-link-variant" title="Link sides" v-model="state.linked"></v-checkbox>
          <v-tab value="sideb" :disabled="state.linked">Side B</v-tab>
        </v-tabs>

        <v-card-text>
          <v-tabs-window v-model="tab">
            <v-tabs-window-item value="sidea">
              <Side id="sidea" v-model="state.sideA" />
            </v-tabs-window-item>

            <v-tabs-window-item value="sideb">
              <Side id="sideb" v-model="state.sideB" />
            </v-tabs-window-item>
          </v-tabs-window>
        </v-card-text>
      </v-card>
    </v-main>
  </v-app>
</template>
