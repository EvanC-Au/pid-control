<script setup>
import { defaults as _defaults } from 'lodash'

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'line1': "",
    'line2': ""
});

</script>

<template>
    <v-expansion-panel-text>
        <v-text-field label="Top Text" v-model="model.line1"></v-text-field>
        <v-text-field label="Bottom Text" v-model="model.line2"></v-text-field>
    </v-expansion-panel-text>
</template>