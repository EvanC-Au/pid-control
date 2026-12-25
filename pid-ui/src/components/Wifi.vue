<script setup>
import { inject, onBeforeUnmount, ref, watch } from 'vue'

const axios = inject('axios')  // inject axios
const open = defineModel({ type: Boolean, default: false })

const status = ref(null)
const loading = ref(false)
const error = ref("")
const chosen = ref(null)        // The network to join: { ssid, security, hidden }
const password = ref("")
const showPassword = ref(false)
let timer = null

const joining = () => status.value?.job?.state === 'joining'

async function load(scan) {
  clearTimeout(timer)
  loading.value = scan
  try {
    status.value = (await axios.get('/api/wifi', { params: scan ? { scan: 1 } : {}, timeout: 30000 })).data
    error.value = ""
  } catch (e) {
    // The connection can drop for a moment while the network changes
    if (!joining()) {
      error.value = e.response?.data?.error || "Couldn't reach the Pi"
    }
  }
  loading.value = false
  if (open.value && joining()) {
    timer = setTimeout(load, 2000, false)
  }
}

async function send(request) {
  error.value = ""
  try {
    await request
    choose(null)
    await load(false)
  } catch (e) {
    error.value = e.response?.data?.error || "Couldn't reach the Pi"
  }
}

function choose(network) {
  chosen.value = network
  password.value = ""
  showPassword.value = false
}

function join() {
  const { ssid, security, hidden } = chosen.value
  send(axios.post('/api/wifi/join', {
    ssid, hidden,
    password: password.value,
    // A hidden network doesn't say what security it has
    security: hidden ? (password.value ? 'wpa-psk' : 'open') : security
  }))
}

const joinSaved = (saved) => send(axios.post(`/api/wifi/saved/${saved.uuid}/join`))

function forget(saved) {
  const warning = saved.connected ? " The Pi is using it now, and will disconnect." : ""
  if (window.confirm(`Forget ${saved.ssid}?${warning}`)) {
    send(axios.delete(`/api/wifi/saved/${saved.uuid}`))
  }
}

const signalIcon = (signal) => `mdi-wifi-strength-${Math.min(4, Math.max(1, Math.ceil(signal / 25)))}`

watch(open, (isOpen) => {
  clearTimeout(timer)
  choose(null)
  if (isOpen) {
    load(true)
  }
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <v-dialog v-model="open" max-width="500" scrollable>
    <v-card title="Wi-Fi">
      <template #append>
        <v-btn icon="mdi-refresh" variant="text" title="Scan again" :loading="loading" :disabled="joining()" @click="load(true)"></v-btn>
        <v-btn icon="mdi-close" variant="text" title="Close" @click="open = false"></v-btn>
      </template>
      <v-card-text>
        <v-alert v-if="error" type="error" class="mb-3">{{ error }}</v-alert>
        <template v-if="status">
          <v-alert v-if="status.job?.state === 'joining'" type="info" class="mb-3">Joining {{ status.job.ssid }}...</v-alert>
          <v-alert v-else-if="status.job?.state === 'failed'" type="error" class="mb-3">{{ status.job.ssid }}: {{ status.job.error }}</v-alert>
          <div class="mb-3">
            <template v-if="status.current">Connected to <b>{{ status.current.ssid }}</b><span v-if="status.current.address"> at {{ status.current.address }}</span></template>
            <template v-else>Not connected to Wi-Fi</template>
          </div>

          <v-form v-if="chosen" @submit.prevent="join">
            <v-text-field v-if="chosen.hidden" label="Network name" v-model="chosen.ssid" autofocus></v-text-field>
            <div v-else class="mb-2">Join <b>{{ chosen.ssid }}</b></div>
            <v-text-field v-if="chosen.security !== 'open'" label="Password" v-model="password" autocomplete="off"
              :type="showPassword ? 'text' : 'password'" :autofocus="!chosen.hidden"
              :hint="chosen.hidden ? 'Leave empty if it doesn\'t have one' : ''"
              :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
              @click:append-inner="showPassword = !showPassword"></v-text-field>
            <v-btn type="submit" color="primary" class="mr-2" :disabled="!chosen.ssid">Join</v-btn>
            <v-btn variant="text" @click="choose(null)">Cancel</v-btn>
          </v-form>

          <template v-else>
            <v-list density="compact">
              <v-list-subheader>Nearby</v-list-subheader>
              <v-list-item v-for="network in status.networks" :key="network.ssid" :title="network.ssid"
                :prepend-icon="signalIcon(network.signal)" :append-icon="network.security === 'open' ? '' : 'mdi-lock'"
                :subtitle="network.connected ? 'Connected' : network.security === 'unsupported' ? 'Not supported' : ''"
                :disabled="joining() || network.connected || network.security === 'unsupported'"
                @click="choose({ ssid: network.ssid, security: network.security, hidden: false })"></v-list-item>
              <v-list-item v-if="!status.networks.length" title="None found"></v-list-item>
              <v-list-item title="Hidden network..." prepend-icon="mdi-wifi-plus" :disabled="joining()"
                @click="choose({ ssid: '', security: '', hidden: true })"></v-list-item>
            </v-list>
            <v-list v-if="status.saved.length" density="compact">
              <v-list-subheader>Saved</v-list-subheader>
              <v-list-item v-for="saved in status.saved" :key="saved.uuid" :title="saved.ssid" :subtitle="saved.connected ? 'Connected' : ''">
                <template #append>
                  <v-btn v-if="!saved.connected" variant="text" size="small" :disabled="joining()" @click="joinSaved(saved)">Join</v-btn>
                  <v-btn variant="text" size="small" :disabled="joining()" @click="forget(saved)">Forget</v-btn>
                </template>
              </v-list-item>
            </v-list>
          </template>
        </template>
        <div v-else-if="loading">Looking for networks...</div>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>
