<script setup>
import { debounce as _debounce, defaults as _defaults } from 'lodash'
import { computed, inject, ref, watch } from 'vue'

const axios = inject('axios')  // inject axios

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'stop': null,
    'directions': ""    // Comma-separated, or empty for all
});

const stops = ref([])
const searching = ref(false)
const directions = ref([])

const search = _debounce((text) => {
    // The box also reports the chosen stop's own name as a search
    if (!text || text === model.value.stop?.name) {
        return
    }
    searching.value = true
    axios.get('/api/ptv/stops/search', { params: { q: text } }).then((response) => {
        stops.value = response.data
    }).finally(() => {
        searching.value = false
    })
}, 400)

function selectStop(stop) {
    model.value.stop = stop
    model.value.directions = ""     // They're different at every stop
}

const selectedDirections = computed({
    get: () => model.value.directions ? model.value.directions.split(",") : [],
    set: (keys) => { model.value.directions = keys.join(",") }
})

// Get the directions for the chosen stop, including when it comes from the saved state
watch(() => model.value.stop && `${model.value.stop.type}/${model.value.stop.id}`, (stop) => {
    directions.value = []
    if (stop) {
        axios.get(`/api/ptv/stops/${stop}/directions`).then((response) => {
            if (stop === `${model.value.stop?.type}/${model.value.stop?.id}`) {
                directions.value = response.data
            }
        })
    }
}, { immediate: true })
</script>

<template>
    <v-expansion-panel-text>
        <v-autocomplete label="Station or stop" :items="stops" item-title="name" :item-value="(stop) => `${stop.type}/${stop.id}`"
            return-object no-filter clearable :loading="searching" :model-value="model.stop"
            @update:model-value="selectStop" @update:search="search"
            no-data-text="Type at least 3 letters of the name, or a PTV stop ID"
            hint="Search by name, or by PTV stop ID for buses and trams" persistent-hint></v-autocomplete>
        <v-select label="Directions" class="mt-4" :items="directions" item-title="name" item-value="key" multiple chips clearable
            v-model="selectedDirections" :disabled="!model.stop" placeholder="All" persistent-placeholder></v-select>
    </v-expansion-panel-text>
</template>
