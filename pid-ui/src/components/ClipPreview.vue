<script setup>
import { debounce as _debounce } from 'lodash'
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'

// Plays a clip as it'll look on the sign

const axios = inject('axios')  // inject axios
const props = defineProps(['name', 'settings'])

const DOT = 4   // Size of each LED, in canvas pixels
const canvas = ref(null)
const error = ref("")
let clip = null
let timer = null
let latest = 0

function draw(frame) {
    const { width, height, delays, dots } = clip
    const context = canvas.value.getContext('2d')
    context.fillStyle = "#000"
    context.fillRect(0, 0, canvas.value.width, canvas.value.height)
    context.fillStyle = "#fb3"
    for (let i = 0; i < width * height; i++) {
        const bit = frame * width * height + i
        if (dots[bit >> 3] & (0x80 >> (bit & 7))) {
            context.fillRect((i % width) * DOT, Math.floor(i / width) * DOT, DOT - 1, DOT - 1)
        }
    }
    timer = setTimeout(draw, delays[frame], (frame + 1) % delays.length)
}

async function load() {
    const request = ++latest
    try {
        const { data } = await axios.get(`/api/clips/${encodeURIComponent(props.name)}/frames`, { params: props.settings })
        if (request !== latest || !canvas.value) {
            return  // The settings have changed again since
        }
        clearTimeout(timer)
        clip = { ...data, dots: Uint8Array.from(atob(data.dots), char => char.charCodeAt(0)) }
        error.value = ""
        draw(0)
    } catch (e) {
        error.value = e.response?.data?.error || "Couldn't load the preview"
    }
}

const reload = _debounce(load, 200)
watch(() => ({ ...props.settings }), reload)
onMounted(load)
onBeforeUnmount(() => {
    latest++
    reload.cancel()
    clearTimeout(timer)
})
</script>

<template>
    <canvas ref="canvas" :width="120 * DOT" :height="14 * DOT" style="width: 100%; display: block; background: black"></canvas>
    <div v-if="error" class="text-error text-caption">{{ error }}</div>
</template>
