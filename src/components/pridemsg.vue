<script setup>
import { defaults as _defaults, isUndefined as _isUndefined } from 'lodash'
import { inject } from 'vue'

const model = defineModel(
    {
        type: Object,
        default: {}
    });

model.value = _defaults(model.value, {
    'msgid': ""
});

const prideMessages = inject('prideMessages');

function strsafe(input, prop) {
    if (_isUndefined(input)) {
        return "";
    } else {
        if (_isUndefined(input[prop])) {
            return "";
        } else {
            return input[prop];
        }
    }
}

function getMsgDisp(msg) {

}

</script>

<template>
    <v-expansion-panel-text>
        <v-item-group mandatory v-model="model.msgid">
            <v-item v-for="(msg) in prideMessages" :value="msg.id" :key="msg.id" v-slot="{ isSelected, toggle }">
                <v-card :variant="isSelected ? 'outlined' : ''" class="prideMsg" dark @click="toggle">
                    <div class="prideLines">
                        <div class="pidfont" v-if="!(_isUndefined(msg['1']))">{{ msg['1'] }}</div>
                        <div class="pidfont" v-if="!(_isUndefined(msg['1']))">{{ msg['1scroll'] }}</div>
                        <div class="pidfont" v-if="!(_isUndefined(msg['2']))">{{ msg['2'] }}</div>
                        <div class="pidfont" v-if="!(_isUndefined(msg['1']))">{{ msg['2scroll'] }}</div>
                    </div>
                </v-card>
            </v-item>
        </v-item-group>
    </v-expansion-panel-text>
</template>