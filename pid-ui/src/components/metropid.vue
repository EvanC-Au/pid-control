<script setup>
import { defaults as _defaults } from 'lodash'
import { inject } from 'vue'

const axios = inject('axios')  // inject axios

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'station': "",
    'filter': "all",
    'plats' : ""
});

var stations = []

axios.get('/api/ptv/stations/metro').then((response) => {
    console.log("here", response.data)

    stations = response.data
})


</script>

<template>
    <v-expansion-panel-text>
        <v-combobox label="Station" :items="stations" item-title="name" item-value="id"
            auto-select-first="exact" v-model="model.station"></v-combobox>
        <v-radio-group inline v-model="model.filter">
            <v-radio label="All" value="all"></v-radio>
       <!--     <v-radio label="Up" value="up"></v-radio>
            <v-radio label="Down" value="down"></v-radio> -->
            <v-radio label="Platform(s)" value="plat"></v-radio>
        </v-radio-group>
        <v-text-field label="Platform(s)" clearable density="comfortable" 
                        v-model="model.plats" v-if="model.filter == 'plat'"
                        hint = "Platform number, or list of numbers separated by commas"></v-text-field>
    </v-expansion-panel-text>
</template>