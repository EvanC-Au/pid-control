<script setup>
import {inject} from 'vue'

const modes = inject('modes')

const props = defineProps(['sideState']);

</script>

<script>
import { defineComponent } from 'vue'
import blank from './blank.vue'
import freetext from './freetext.vue'


export default defineComponent({
  components: {
    blank,
    freetext,
  },
});
</script>

<template>

  <v-expansion-panels variant="accordion" v-model="sideState.mode">
    <v-expansion-panel v-for="(mode) in modes" :value="mode.id" :key="mode.id">
      <v-expansion-panel-title collapse-icon="mdi-radiobox-marked" expand-icon="mdi-radiobox-blank">{{
    mode.name }}</v-expansion-panel-title>
      <component :is="mode.id"></component>
    </v-expansion-panel>
  </v-expansion-panels>
</template>
