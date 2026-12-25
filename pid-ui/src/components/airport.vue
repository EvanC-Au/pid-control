<script setup>
import { defaults as _defaults } from 'lodash'
import { inject, ref, watch } from 'vue'

const axios = inject('axios')  // inject axios

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'airport': null,
    'terminal': "",     // Empty for all
    'count': 5
});

const airports = ref([])
const terminals = ref([])
const usage = ref(null)

axios.get('/api/airports').then((response) => {
    airports.value = response.data
})
axios.get('/api/airports/usage').then((response) => {
    usage.value = response.data
})

const airportName = (airport) => airport ? `${airport.city} (${airport.iata})` : ""

function selectAirport(airport) {
    model.value.airport = airport
    model.value.terminal = ""   // They're different at every airport
}

// Including when the airport comes from the saved state
watch(() => model.value.airport?.icao, (icao) => {
    terminals.value = []
    if (icao) {
        axios.get(`/api/airports/${icao}/terminals`).then((response) => {
            if (icao === model.value.airport?.icao) {
                terminals.value = response.data
            }
        })
    }
}, { immediate: true })
</script>

<template>
    <v-expansion-panel-text>
        <v-autocomplete label="Airport" :items="airports" :item-title="airportName" item-value="icao" return-object
            auto-select-first clearable :model-value="model.airport" @update:model-value="selectAirport"></v-autocomplete>
        <v-combobox label="Terminal" :items="terminals" clearable :disabled="!model.airport"
            :model-value="model.terminal" @update:model-value="(terminal) => model.terminal = terminal || ''"
            placeholder="All" persistent-placeholder
            :hint="model.airport?.icao === 'YBBN' ? 'D is domestic, I is international' : 'Leave empty for all, or type one that isn\'t listed'"
            persistent-hint></v-combobox>
        <v-slider label="Flights" class="mt-4" :min="1" :max="10" :step="1" thumb-label="always"
            v-model="model.count"></v-slider>
        <div v-if="usage" class="text-caption">
            Free flight data used this month: {{ Math.round(usage.spent / usage.limit * 100) }}%
        </div>
    </v-expansion-panel-text>
</template>
