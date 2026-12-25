<script setup>
import { throttle as _throttle } from 'lodash'
import { inject, ref } from 'vue'

const axios = inject('axios')  // inject axios

const percent = ref(50)
const min = ref(5)
const available = ref(true)

function load(open) {
  if (open) {
    axios.get('/api/brightness').then((response) => {
      percent.value = response.data.percent
      min.value = response.data.min
      available.value = response.data.available
    })
  }
}

// Changes straight away, without needing to be saved
const send = _throttle((value) => {
  axios.put('/api/brightness', { percent: value })
}, 100)
</script>

<template>
  <v-btn icon title="Brightness">
    <v-icon>mdi-brightness-6</v-icon>
    <v-menu activator="parent" :close-on-content-click="false" @update:model-value="load">
      <v-card width="300" class="pa-4">
        <div class="mb-2">Brightness: {{ percent }}%</div>
        <v-slider v-model="percent" :min="min" :max="100" :step="1" color="primary" hide-details
          aria-label="Brightness" @update:model-value="send"></v-slider>
        <div v-if="!available" class="text-caption mt-2">Can't reach the sign's brightness control</div>
      </v-card>
    </v-menu>
  </v-btn>
</template>
