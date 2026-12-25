<script setup>
import { defaults as _defaults } from 'lodash'
import TextPreview from './TextPreview.vue'

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'line1': "",
    'line2': ""
});

const MAX_LENGTH = 200     // Takes about 20 seconds to scroll past
</script>

<template>
    <v-expansion-panel-text>
        <v-text-field label="Top Text" :maxlength="MAX_LENGTH" counter v-model="model.line1"></v-text-field>
        <v-text-field label="Bottom Text" :maxlength="MAX_LENGTH" counter v-model="model.line2"></v-text-field>
        <TextPreview class="mt-2" :lines="[model.line1, model.line2]" />
    </v-expansion-panel-text>
</template>