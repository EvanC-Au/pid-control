/**
 * main.js
 *
 * Bootstraps Vuetify and other plugins then mounts the App`
 */

// Plugins
import { registerPlugins } from '@/plugins'

// Components
import App from './App.vue'
import Side from './components/Side.vue'

// Composables
import { createApp } from 'vue'

import axios from 'axios'
import VueAxios from 'vue-axios'

const app = createApp(App)

registerPlugins(app)
app.use(VueAxios, axios)
app.provide('axios', app.config.globalProperties.axios)  // provide 'axios'

app.component('Side', Side)

app.mount('#app')
