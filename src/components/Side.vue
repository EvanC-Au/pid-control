<script setup>
import { onMounted, ref, inject, watchEffect } from 'vue'
import { capitalize } from 'lodash'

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
      <v-expansion-panel-title collapse-icon="mdi-checkbox-marked-outline" expand-icon="mdi-checkbox-blank-outline">{{
    mode.name }}</v-expansion-panel-title>
      <component :is="mode.id"></component>
    </v-expansion-panel>
  </v-expansion-panels>
</template>
