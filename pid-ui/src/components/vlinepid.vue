<script setup>
import { defaults as _defaults } from 'lodash'
import { inject, ref } from 'vue'

const axios = inject('axios')  // inject axios

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'station': "",
    'filter': "all",
    'countdown': true
});

const stations = ref([])

axios.get('/api/ptv/stations/vline').then((response) => {
    stations.value = response.data
})
</script>

<template>
    <v-expansion-panel-text>
        <v-combobox label="Station" :items="stations" item-title="name" item-value="id"
            auto-select-first="exact" v-model="model.station"></v-combobox>
        <v-radio-group inline v-model="model.filter" hint="Up is towards Melbourne, down is away from it" persistent-hint>
            <v-radio label="All" value="all"></v-radio>
            <v-radio label="Up" value="up"></v-radio>
            <v-radio label="Down" value="down"></v-radio>
        </v-radio-group>
        <v-switch label="Show countdown" color="primary" v-model="model.countdown"
            hint="Minutes until the train is scheduled to depart. The real signs only showed the time" persistent-hint></v-switch>
    </v-expansion-panel-text>
</template>
