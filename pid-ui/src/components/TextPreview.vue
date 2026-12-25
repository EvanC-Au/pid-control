<script setup>
import { debounce as _debounce } from 'lodash'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

// Shows lines of text as they'll look on the sign, including scrolling

const props = defineProps(['lines'])

const DOT = 4   // Size of each LED, in canvas pixels
const WIDTH = 120
const LINE_HEIGHT = 7

// The same as startDescScroll in pid-serve's display page
const WAIT_MS = 3500
const DOTS_PER_SECOND = 60
const REPEAT_MS = 500

const canvas = ref(null)
let shown = []          // For each line: { text, dots, width, height, started }
let latest = 0
let animation = null
let lastDrawn = ""

// pid-serve draws the text, so it's exactly what the sign gets
async function loadLine(text) {
    const image = new Image()
    image.src = `/text/${encodeURIComponent(text || " ")}`
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    const source = document.createElement('canvas')
    source.width = width
    source.height = height
    const context = source.getContext('2d')
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, width, height)
    const dots = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4] > 127 ? 1 : 0)
    return { text, dots, width, height, started: performance.now() }
}

async function load() {
    const request = ++latest
    try {
        // Leave a line that hasn't changed, so it doesn't start scrolling again
        const lines = await Promise.all(props.lines.map((text, i) => shown[i]?.text === text ? shown[i] : loadLine(text)))
        if (request === latest) {
            shown = lines
            lastDrawn = ""
        }
    } catch (e) {
        console.error("Failed to load the preview:", e.message)
    }
}

function getOffset({ width, started }) {
    if (width <= WIDTH) {
        return 0
    }
    const scrollMs = width / DOTS_PER_SECOND * 1000
    const elapsed = (performance.now() - started) % (WAIT_MS + scrollMs + REPEAT_MS)
    return Math.min(Math.max(Math.floor((elapsed - WAIT_MS) / 1000 * DOTS_PER_SECOND), 0), width)
}

function draw() {
    animation = requestAnimationFrame(draw)
    const offsets = shown.map(getOffset)
    if (!canvas.value || offsets.join() === lastDrawn) {
        return
    }
    lastDrawn = offsets.join()
    const context = canvas.value.getContext('2d')
    context.fillStyle = "#000"
    context.fillRect(0, 0, canvas.value.width, canvas.value.height)
    context.fillStyle = "#fb3"
    shown.forEach(({ dots, width, height }, line) => {
        for (let y = 0; y < Math.min(height, LINE_HEIGHT); y++) {
            for (let x = 0; x < WIDTH && x + offsets[line] < width; x++) {
                if (dots[y * width + x + offsets[line]]) {
                    context.fillRect(x * DOT, (line * LINE_HEIGHT + y) * DOT, DOT - 1, DOT - 1)
                }
            }
        }
    })
}

const reload = _debounce(load, 150)
watch(() => [...props.lines], reload)
onMounted(() => {
    load()
    draw()
})
onBeforeUnmount(() => {
    latest++
    reload.cancel()
    cancelAnimationFrame(animation)
})
</script>

<template>
    <canvas ref="canvas" :width="WIDTH * DOT" :height="2 * LINE_HEIGHT * DOT" style="width: 100%; display: block; background: black"></canvas>
</template>
