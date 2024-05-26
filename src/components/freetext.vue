<script setup>

const props = defineProps({
    data: {
        type: Object,
        default: {
            'line1': "",
            'line2': ""
        }
    }
});

</script>

<template>
    <v-expansion-panel-text>
        <v-text-field label="Top Text" v-model="data.line1"></v-text-field>
        <v-text-field label="Bottom Text" v-model="data.line2"></v-text-field>
    </v-expansion-panel-text>
</template>