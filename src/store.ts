
import { Dexie, Entity, type EntityTable } from 'dexie'

class ConfigField extends Entity<Store> {
    name!: string
    value!: string
}
class FilterStateField extends Entity<Store> {
    name!: string
    value!: number
    enabled: boolean = false
}

class ImageImteField extends Entity<Store> {
    id!: string
    src!: string
    name!: string
    updatedAt!: number
    deletedAt: number = 0
}

export interface FilterState {
    value: number
    enabled: boolean
}

export interface ImageItem {
    id: string
    src: string
    name: string
    updatedAt: number
    deletedAt: number
}

class Store extends Dexie {
    private configValues!: EntityTable<ConfigField, 'name'>
    private filterStates!: EntityTable<FilterStateField, 'name'>
    private imageItems!: EntityTable<ImageImteField, 'id'>

    constructor() {
        super('SimpleSketch')
        this.version(1).stores({
            configValues: '&name',
            filterStates: '&name, value, enabled',
            imageItems: '&id, name, updatedAt, deletedAt',
        })
        this.configValues.mapToClass(ConfigField)
        this.filterStates.mapToClass(FilterStateField)
        this.imageItems.mapToClass(ImageImteField)
    }
    async getConfigValue(name: string): Promise<string | undefined> {
        return (await this.configValues.get(name))?.value
    }
    async setConfigValue(name: string, value: string) {
        await this.configValues.put({ name: name, value: value })
    }
    async getFilterStates(): Promise<{ [key: string]: FilterState }> {
        const states: { [key: string]: FilterState } = {
            noise: { value: 2.0, enabled: true },
            kalman: { value: 10, enabled: true },
            string: { value: 1/*8*/, enabled: true },
            postProcess: { value: 3, enabled: true },
        }
        for (const state of await this.filterStates.toArray()) {
            states[state.name] = state
        }
        return states
    }
    async setFilterState(name: string, state: FilterState): Promise<void> {
        this.filterStates.put({ name: name, value: state.value, enabled: state.enabled })
    }

    async getAllImages(): Promise<ImageItem[]> {
        const images: ImageItem[] = []
        for (const image of await this.imageItems.where('deletedAt').equals(0).toArray()) {
            images.push({
                id: image.id,
                src: image.src,
                name: image.name,
                updatedAt: image.updatedAt,
                deletedAt: image.deletedAt,
            })
        }
        return images
    }

    async getAllDeletedImages(): Promise<ImageItem[]> {
        const images: ImageItem[] = []
        for (const image of await this.imageItems.where('deletedAt').notEqual(0).toArray()) {
            images.push({
                id: image.id,
                src: image.src,
                name: image.name,
                updatedAt: image.updatedAt,
                deletedAt: image.deletedAt,
            })
        }
        return images
    }

    async getImage(id: string) {
        const image = await this.imageItems.get(id)
        if (image) {
            return {
                id: image.id,
                src: image.src,
                name: image.name,
                updatedAt: image.updatedAt,
                deletedAt: image.deletedAt,
            }
        }
        return null
    }

    async setImage(image: ImageItem) {
        this.imageItems.put({
            id: image.id,
            src: image.src,
            name: image.name,
            updatedAt: image.updatedAt,
            deletedAt: image.deletedAt
        })
    }

    async deleteImage(id: string) {
        this.imageItems.delete(id)
    }
}

export const store = new Store()