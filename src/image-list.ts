import { stretchStrokeToPng, PenStroke, Size } from './image-tools'
import { store, ImageItem } from "./store"
import styles from './assets/image-list.css?inline';
import template from './assets/image-list.html?raw'

const blobToBase64 = (blob: Blob | File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(reader.result as string)
        reader.onerror = reject
        reader.readAsDataURL(blob)
    });
}

export class ImageGallery extends HTMLElement {
    private shadow: ShadowRoot;
    private images: {
        [key: string]: {
            imageItem: ImageItem,
            strokes?: PenStroke[] | null,
            size?: Size | null,
            imgElement?: HTMLImageElement | null,
            card?: HTMLElement | null,
        }
    } = {}
    private isDeletedFolder = false

    constructor() {
        super();
        this.shadow = this.attachShadow({ mode: 'open' });
    }

    async connectedCallback() {
        this.renderBase()
        await this.loadAndRenderImages()
    }

    // --- UI レンダリング ---
    private renderBase() {
        this.shadow.innerHTML = `<style>${styles}</style>${template}`

        const dropZone = this.shadow.getElementById('drop-zone')!;
        const fileInput = this.shadow.getElementById('file-input') as HTMLInputElement;

        dropZone.onclick = () => fileInput.click();
        fileInput.onchange = (e) => this.handleFiles((e.target as HTMLInputElement).files);
        const switchControls = () => {
            this.isDeletedFolder = !this.isDeletedFolder
            const list = this.shadow.getElementById('list')!
            list.innerHTML = ''
            this.shadow.querySelector(".container")?.classList.toggle("trash-folder")
            this.loadAndRenderImages()
        }
        this.shadow.getElementById("deleteFolder")?.addEventListener("click", switchControls)
        this.shadow.getElementById("imageFolder")?.addEventListener("click", switchControls)
    }
    private async getUniqueFileName(fullName: string): Promise<string> {
        const items = await store.getAllImages()
        // 1. 既存の名前を Set にして検索を高速化
        const nameSet = new Set(items.map(item => item.name))
        // 重複がなければそのまま返す
        if (!nameSet.has(fullName)) {
            return fullName
        }
        // 2. 拡張子の位置を特定して分割
        // 最後のドットを探す（隠しファイルやドットがない場合を考慮）
        const lastDotIndex = fullName.lastIndexOf(".")
        // ドットがない、または先頭にある場合は拡張子なしとして扱う
        const hasExtension = lastDotIndex > 0
        const baseName = hasExtension ? fullName.substring(0, lastDotIndex) : fullName
        const extension = hasExtension ? fullName.substring(lastDotIndex) : ""
        // 3. 重複がなくなるまでカウントアップ
        let counter = 1
        let uniqueName = fullName
        while (nameSet.has(uniqueName)) {
            uniqueName = `${baseName}-${counter}${extension}`;
            counter++
        }
        return uniqueName
    }
    async addEmptyImage(width: number, height: number) {
        const scale = Math.min(1, 200 / height)
        const blob = await stretchStrokeToPng(scale, [], { width: width, height: height })
        if (blob) {
            const data: ImageItem = {
                id: crypto.randomUUID(),
                src: await blobToBase64(blob),
                name: await this.getUniqueFileName(`${new Date().toLocaleDateString('sv-SE').replaceAll('-', '')}.png`),
                updatedAt: Date.now(),
                deletedAt: 0,
            };
            await store.setImage(data)
            if (!this.isDeletedFolder) {
                this.createCardUI(data, true)
            }
            return { ...data, img: { width: width, height: height } }
        }
        return undefined
    }
    async setImage(id: string, strokes: PenStroke[], size: Size): Promise<string> {
        const scale = Math.min(1, 200 / size.height)
        const blob = await stretchStrokeToPng(scale, strokes, size)
        if (blob) {
            const item = this.images[id]
            if (item) {
                item.imageItem.src = await blobToBase64(blob)
                item.strokes = structuredClone(strokes)
                item.size = size
                if (item.imgElement) {
                    item.imgElement.src = item.imageItem.src
                }
                item.imageItem.deletedAt = 0
                await store.setImage(item.imageItem)
            } else {
                const data: ImageItem = {
                    id: crypto.randomUUID(),
                    src: await blobToBase64(blob),
                    name: await this.getUniqueFileName(`${new Date().toLocaleDateString('sv-SE').replaceAll('-', '')}.png`),
                    updatedAt: Date.now(),
                    deletedAt: 0,
                };
                await store.setImage(data)
                if (!this.isDeletedFolder) {
                    this.createCardUI(data, true)
                }
                return data.id
            }
        }
        return id
    }

    private async loadAndRenderImages() {
        this.images = {}
        const images = this.isDeletedFolder
            ? await store.getAllDeletedImages()
            : await store.getAllImages()
        images.sort((a, b) => b.updatedAt - a.updatedAt).forEach(img => this.createCardUI(img))
    }
    private async handleFiles(files: FileList | null) {
        if (!files) return;
        for (const file of Array.from(files)) {
            let src = await blobToBase64(file)
            if (src.startsWith("data:application/json;base64,")) {
                const rawBase64 = src.split(',')[1] || src
                src = ""
                try {
                    const json = JSON.parse(atob(rawBase64))
                    if (json.stroke && json.size) {
                        const scale = Math.min(1, 200 / json.size.height)
                        const blob = await stretchStrokeToPng(scale, json.stroke, json.size)
                        if (blob) {
                            src = await blobToBase64(blob)
                        }
                    }
                } catch (error) {
                    console.log(error)
                }
            }
            if (src.length > 0) {
                const data: ImageItem = {
                    id: crypto.randomUUID(),
                    src: src,
                    name: file.name,
                    updatedAt: Date.now(),
                    deletedAt: 0,
                };
                await store.setImage(data)
                this.createCardUI(data, true);
            }
        }
    }

    private createCardUI(data: ImageItem, prepend = false) {
        const isDeleted = data.deletedAt
        const list = this.shadow.getElementById('list')!;
        const card = document.createElement('div');
        card.className = isDeleted ? 'card deleted' : 'card';
        card.innerHTML = isDeleted
            ? `<button class="card-btn del-restorer-btn"></button><button class="card-btn del-forever-btn"></button><img src="${data.src}" loading="lazy"><div class="info"><span>${data.name}</span></div>`
            : `<button class="card-btn del-btn"></button><img src="${data.src}" loading="lazy"><div class="info"><input type="text" class="image-name" value="${data.name}"></div>`;
        const remvoeImage = (deleteType: string) => {
            card.remove()
            delete this.images[data.id]
            this.dispatchEvent(new CustomEvent('image-remove', {
                detail: { ...data, deleteType: deleteType }, // 画像情報（ID, src, 名前）を渡す
                bubbles: true,
                composed: true // Shadow DOMの境界を越える設定
            }));
        }
        card.querySelector('.del-btn')?.addEventListener('click', async () => {
            data.deletedAt = Date.now()
            await store.setImage(data)
            remvoeImage("delete")
        })
        card.querySelector('.del-restorer-btn')?.addEventListener('click', async () => {
            data.deletedAt = 0
            await store.setImage(data)
            remvoeImage("resore")
        })
        card.querySelector('.del-forever-btn')?.addEventListener('click', async () => {
            await store.deleteImage(data.id)
            remvoeImage("forever")
        })
        // 選択処理 & カスタムイベントの発行
        const imgElement = card.querySelector('img')! as HTMLImageElement
        imgElement.addEventListener('click', (e) => {
            this.shadow.querySelectorAll('.card').forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');
            const img = (e.target as HTMLImageElement);
            // 外部への通知
            this.dispatchEvent(new CustomEvent('image-select', {
                detail: { ...data, img: { width: img.naturalWidth, height: img.naturalHeight } }, // 画像情報（ID, src, 名前）を渡す
                bubbles: true,
                composed: true // Shadow DOMの境界を越える設定
            }));
        });
        // 名前変更処理
        card.querySelector('input')?.addEventListener('change', async (e) => {
            const newName = (e.target as HTMLInputElement).value;
            data.name = newName
            data.updatedAt = Date.now()
            await store.setImage(data)
        });

        this.images[data.id] = { imageItem: data, imgElement: imgElement, card: card }

        prepend ? list.prepend(card) : list.appendChild(card);
    }
}

customElements.define('image-gallery', ImageGallery);