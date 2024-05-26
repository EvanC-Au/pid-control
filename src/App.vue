<script setup>
import { provide, ref, inject, onMounted } from 'vue'

const axios = inject('axios')  // inject axios

const tab = ref("sidea");
const modes = ref();
const prideMessages = ref([0]);
const state = ref({ 'linked': true, 'sideA': {}, 'sideB': {} });

provide('modes', modes);
provide('prideMessages', prideMessages);
provide('state', state);

function loadStatics() {
  axios.get('/api/modes').then((response) => {
    modes.value = response.data;
  });
  axios.get('/api/pride').then((response) => {
    prideMessages.value = response.data;;
  })
}

function getState() {
  axios.get('/api/state').then((response) => {
    state.value = response.data;
  });
}

function setStateMode(modeA, modeB) {
    axios.put('/api/state/modeA', modeA);
    if (typeof modeB != "undefined") {
      axios.put('/api/state/modeB', modeB);
    }
}

function setStateData(data) {
  axios.put('/api/state/data', data);
}

function setStateLink(link) {
  axios.put('/api/state/link', link);
}

function saveState() {
  setStateLink(JSON.stringify(state.value.linked));
}

onMounted(() => {
  loadStatics();
  getState();
});

</script>

<template>
  <v-app>
    <v-main>
      <v-app-bar :elevation="2" color="primary">
        <v-app-bar-title>PID Controller</v-app-bar-title>
        <div style="padding: 2% 20px 0 0">
        <v-switch label="Link Sides" v-model="state.linked"></v-switch>
      </div>

        <v-btn icon>
          <v-icon @click="saveState">mdi-content-save</v-icon>
        </v-btn>

        <v-btn icon>
          <v-icon>mdi-dots-vertical</v-icon>
          <v-menu activator="parent">
            <v-list>
              <v-list-item>
                <v-list-item-title>Cancel</v-list-item-title>
              </v-list-item>
              <v-list-item>
                <v-list-item-title>Reboot Controller</v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
        </v-btn>


      </v-app-bar>
      <v-card>
        <v-tabs v-model="tab" bg-color="primary" fixed-tabs>
          <v-tab value="sidea">Side A</v-tab>
          <v-tab value="sideb" disabled>Side B</v-tab>
        </v-tabs>

        <v-card-text>
          <v-tabs-window v-model="tab">
            <v-tabs-window-item value="sidea">
              <Side :side-state="state.sideA" />
            </v-tabs-window-item>

            <v-tabs-window-item value="sideb">
              <Side :side-state="state.sideB" />
            </v-tabs-window-item>
          </v-tabs-window>
        </v-card-text>
      </v-card>
    </v-main>

    <AppFooter />
  </v-app>
</template>
