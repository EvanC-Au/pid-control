<script setup>
import { provide, ref, inject, onMounted } from 'vue'
import { defaults as _defaults, set as _set, merge as _merge, pick as _pick } from 'lodash'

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

provide('modes', modes);
provide('prideMessages', prideMessages);
provide('state', state);

function loadStatics() {
  axios.get('/api/modes').then((response) => {
    modes.value = response.data;

    let dataTemplate = {};
    modes.value.forEach((mode) => {
      dataTemplate = _set(dataTemplate, mode.id, {});
    });

    _defaults(state.value.sideA.data, dataTemplate);
    _defaults(state.value.sideB.data, dataTemplate);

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
              <Side id="sidea" v-model="state.sideA" />
            </v-tabs-window-item>

            <v-tabs-window-item value="sideb">
              <Side id="sideb" v-model="state.sideB" />
            </v-tabs-window-item>
          </v-tabs-window>
        </v-card-text>
      </v-card>
    </v-main>

    <AppFooter />
  </v-app>
</template>
