import { store, FilterState } from "./store"
import { capitalizeFirstLetter } from './text-tools'
import {
    StabilizedPointer,
    noiseFilter,
    kalmanFilter,
    stringFilter,
    gaussianKernel,
} from '@stroke-stabilizer/core'
import styles from './assets/filter-setting.css?inline'
import template from './assets/filter-setting.html?raw'

// Create pointer with current filter settings
const createStabilizedPointer = (filterState: { [key: string]: FilterState }) => {
    const pointer = new StabilizedPointer()

    if (filterState.noise.enabled) {
        pointer.addFilter(
            noiseFilter({ minDistance: filterState.noise.value })
        )
    }

    if (filterState.kalman.enabled) {
        // strength 0-100 maps to processNoise 1.0-0.1, measurementNoise 0.05-1.0
        const t = filterState.kalman.value / 100
        pointer.addFilter(
            kalmanFilter({
                processNoise: 1.0 - t * 0.9,
                measurementNoise: 0.05 + t * 0.95,
            })
        )
    }

    if (filterState.string.enabled) {
        pointer.addFilter(
            stringFilter({ stringLength: filterState.string.value })
        )
    }

    if (filterState.postProcess.enabled) {
        pointer.addPostProcess(
            gaussianKernel({ size: filterState.postProcess.value })
        )
    }

    return pointer
}

export class FilterSetting extends HTMLElement {
    private shadow: ShadowRoot
    private filterState: { [key: string]: FilterState } = {}
    private initialized: Promise<void>

    constructor() {
        super()
        this.shadow = this.attachShadow({ mode: 'open' })
        this.initialized = this.init()
    }

    private async init() {
        await this.renderBase()
    }
    async connectedCallback() {
        await this.initialized
    }

    private async renderBase() {
        this.shadow.innerHTML = `<style>${styles}</style>${template}`
        this.filterState = await store.getFilterStates()
        for (const name of ['noise', 'kalman', 'string', 'postProcess']) {
            const state = this.filterState[name]
            const checkbox = this.shadow.getElementById(`filter${capitalizeFirstLetter(name)}`)! as HTMLInputElement // Filter checkbox
            const input = this.shadow.getElementById(`${name}Strength`)! as HTMLInputElement // Filter strength slider
            const display = this.shadow.getElementById(`${name}Value`)! // Filter value display

            checkbox.checked = state.enabled
            input.value = `${state.value}`
            display.textContent = `${state.value}`
            // Filter checkbox event listener
            checkbox.addEventListener('change', e => {
                state.enabled = (e.target as HTMLInputElement).checked
                store.setFilterState(name, state)
                this.pointerChange()
            })
            // Filter strength slider event listener
            input.addEventListener('input', e => {
                state.value = parseInt((e.target as HTMLInputElement).value)
                display.textContent = (e.target as HTMLInputElement).value
                store.setFilterState(name, state)
                this.pointerChange()
            })
        }
    }
    private async pointerChange() {
        this.dispatchEvent(new CustomEvent('pointer-change', {
            detail: { pointer: await this.getPointer() },
            bubbles: true,
            composed: true,
        }))
    }
    async getPointer(): Promise<StabilizedPointer> {
        await this.initialized
        return createStabilizedPointer(this.filterState)
    }
}

customElements.define('filter-setting', FilterSetting)