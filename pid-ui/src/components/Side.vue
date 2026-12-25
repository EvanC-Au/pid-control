<script setup>
import {inject} from 'vue'

const modes = inject('modes')


const model = defineModel(
  {
    type: Object,
    default: {
      "mode": "blank",
      "data": {}
    }
  }
);
</script>

<script>
import { defineComponent } from 'vue'
import blank from './blank.vue'
import freetext from './freetext.vue'
import pridemsg from './pridemsg.vue'
import metropid from './metropid.vue'
import vlinepid from './vlinepid.vue'
import smartbus from './smartbus.vue'
import clips from './clips.vue'
import airport from './airport.vue'


export default defineComponent({
  components: {
    blank,
    freetext,
    pridemsg,
    metropid,
    vlinepid,
    smartbus,
    clips,
    airport,
  },
});
</script>

<template>

  <v-expansion-panels variant="accordion" v-model="model.mode">
    <v-expansion-panel v-for="(mode) in modes" :value="mode.id" :key="mode.id" :disabled="mode.unavailable">
      <v-expansion-panel-title collapse-icon="mdi-radiobox-marked" expand-icon="mdi-radiobox-blank">{{
    mode.name }}{{ mode.unavailable ? " (coming soon)" : "" }}</v-expansion-panel-title>
      <component :is="mode.id" v-model="model.data[mode.id]"></component>
    </v-expansion-panel>
  </v-expansion-panels>
</template>
