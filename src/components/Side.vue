<script setup>
import {onMounted, ref, inject, watchEffect} from 'vue'
import {capitalize} from 'lodash'

const modes  = inject('modes')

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
    <v-expansion-panels variant="accordion">
        <v-expansion-panel v-for="(mode, modeidx) in modes" :key="modeidx">
            <v-expansion-panel-title collapse-icon="mdi-checkbox-marked-outline" expand-icon="mdi-checkbox-blank-outline">{{ mode.name }}</v-expansion-panel-title>
            <component :is="mode.id"></component>
        </v-expansion-panel>       
    </v-expansion-panels>
</template>