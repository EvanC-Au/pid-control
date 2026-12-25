<script setup>
import { debounce as _debounce, defaults as _defaults } from 'lodash'
import { computed, inject, ref } from 'vue'
import ClipPreview from './ClipPreview.vue'

const axios = inject('axios')  // inject axios

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'clip': ""      // Empty for all of them, one after another
});

const clips = ref([])
const editing = ref(null)
const uploading = ref(false)
const errors = ref([])

const choices = computed(() => [
    { title: "All clips, one after another", value: "" },
    ...clips.value.map(clip => ({ title: clip.name.replace(/\.gif$/i, ""), value: clip.name }))
])

const getError = (e) => e.response?.data?.error || "Couldn't reach the PID Controller"
const getURL = (name) => `/api/clips/${encodeURIComponent(name)}`

async function loadClips() {
    try {
        clips.value = (await axios.get('/api/clips')).data
    } catch (e) {
        errors.value = [getError(e)]
    }
}
loadClips()

async function upload(files) {
    errors.value = []
    uploading.value = true
    for (const file of [files].flat().filter(Boolean)) {
        try {
            await axios.put(getURL(file.name), file, { headers: { 'Content-Type': 'image/gif' } })
        } catch (e) {
            errors.value.push(`${file.name}: ${getError(e)}`)
        }
    }
    uploading.value = false
    await loadClips()
}

async function remove(clip) {
    if (!confirm(`Delete ${clip.name} from the PID Controller?`)) {
        return
    }
    errors.value = []
    try {
        await axios.delete(getURL(clip.name))
        if (model.value.clip === clip.name) {
            model.value.clip = ""
        }
    } catch (e) {
        errors.value = [getError(e)]
    }
    await loadClips()
}

// One for each clip, so that changing another one straight away doesn't cancel this one
const savers = {}
function saveSettings(clip) {
    savers[clip.name] ??= _debounce((settings) => {
        axios.put(`${getURL(clip.name)}/settings`, settings).catch((e) => { errors.value = [getError(e)] })
    }, 500)
    savers[clip.name]({ ...clip.settings })
}
</script>

<template>
    <v-expansion-panel-text>
        <v-select label="Play" :items="choices" v-model="model.clip"></v-select>

        <v-file-input label="Add GIFs" accept="image/gif,.gif" multiple :model-value="[]" :loading="uploading"
            :disabled="uploading" prepend-icon="mdi-upload" @update:model-value="upload"
            hint="About 10 seconds long works well. Simple, high contrast clips look best" persistent-hint></v-file-input>
        <v-alert v-for="error in errors" :key="error" type="error" density="compact" class="mt-2">{{ error }}</v-alert>

        <div v-for="clip in clips" :key="clip.name" class="mt-4">
            <div class="d-flex align-center">
                <span class="flex-grow-1 text-truncate">{{ clip.name.replace(/\.gif$/i, "") }}</span>
                <v-btn icon="mdi-tune" size="small" variant="text" title="Adjust"
                    @click="editing = editing === clip.name ? null : clip.name"></v-btn>
                <v-btn icon="mdi-delete" size="small" variant="text" title="Delete" @click="remove(clip)"></v-btn>
            </div>
            <ClipPreview :name="clip.name" :settings="clip.settings"></ClipPreview>
            <div v-if="editing === clip.name" class="mt-2">
                <v-radio-group inline label="Size" v-model="clip.settings.fit" @update:model-value="saveSettings(clip)" hide-details>
                    <v-radio label="Fill (cropped)" value="fill"></v-radio>
                    <v-radio label="Stretch" value="stretch"></v-radio>
                    <v-radio label="Whole picture" value="whole"></v-radio>
                </v-radio-group>
                <v-slider v-if="clip.settings.fit === 'fill'" label="Up/down" min="0" max="100" step="1" hide-details
                    v-model="clip.settings.position" @update:model-value="saveSettings(clip)"></v-slider>
                <v-radio-group inline label="Shading" v-model="clip.settings.shading" @update:model-value="saveSettings(clip)" hide-details>
                    <v-radio label="Dots" value="dots"></v-radio>
                    <v-radio label="Solid" value="solid"></v-radio>
                </v-radio-group>
                <v-slider label="Brightness" min="-100" max="100" step="1" hide-details
                    v-model="clip.settings.brightness" @update:model-value="saveSettings(clip)"></v-slider>
                <div class="text-caption">These are saved as you change them, and used the next time the clip plays.</div>
            </div>
        </div>
    </v-expansion-panel-text>
</template>
