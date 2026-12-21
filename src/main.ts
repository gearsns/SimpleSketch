import './style.css'
import './filter-setting'
import './image-list'
import './toast'
import { ImageGallery } from './image-list'
import { extractJsonFromImgSrcPng, Size } from './image-tools'
import { downloadBlob, uploadBlob } from './url-tools'
import { createMainCanvas } from './main-canvas'
import { FilterSetting } from './filter-setting'
import { StabilizedPointer } from '@stroke-stabilizer/core'
import { store } from "./store"
import { MyToastProvider } from './toast'

(async function () {
  const mainCanvas = createMainCanvas('canvas')
  let currentImgId: string = ''
  let saveTimerId: number = 0
  //
  const sendToast = (message: string, type: 'success' | 'error') => {
    const toast = document.querySelector<MyToastProvider>('#toaster')
    toast?.push(message, type, 3000)
  }
  // canvas
  /// main callback
  const undoBUtton = document.getElementById("undo")! as HTMLButtonElement
  const redoBUtton = document.getElementById("redo")! as HTMLButtonElement
  mainCanvas.onChangeScale((s: number) => {
    document.getElementById("zoomValue")!.textContent = `${Math.round(s * 100)}%`
  })
  mainCanvas.onChangeStroke(() => {
    undoBUtton.disabled = !mainCanvas.canUndo()
    redoBUtton.disabled = !mainCanvas.canRedo()
    autoSave()
  })
  const save = async () => {
    currentImgId = await saveImage()
    sendToast("保存しました", "success")
  }
  const autoSave = () => {
    if (saveTimerId !== 0) {
      clearTimeout(saveTimerId)
    }
    saveTimerId = setTimeout(async () => {
      currentImgId = await saveImage()
    }, 5.0 * 1000)
  }
  // Menu
  /// Top
  const toggleMenu = () => {
    document.getElementById("topTools")!.classList.toggle("is-hidden")
    document.getElementById("toolMenu")!.classList.toggle("is-hidden")
  }
  document.getElementById("expand")!.addEventListener("click", toggleMenu)
  document.getElementById("topSave")!.addEventListener("click", save)
  document.getElementById("collapse")!.addEventListener("click", toggleMenu)
  const panels = document.querySelectorAll('.menu-panel')
  document.querySelectorAll(".menu-items button").forEach(button => {
    button.addEventListener("click", () => {
      const targetId = button.getAttribute("data-target")
      const targetPanel = document.getElementById(targetId!)
      panels.forEach(panel => {
        if (panel != targetPanel) {
          panel.classList.add("is-hidden")
        }
      })
      targetPanel?.classList.remove("is-hidden")
    })
  })
  /// File
  document.getElementById("menuNew")!.addEventListener("click", async _ => {
    await saveImage()
    await createNewImage()
  })
  document.getElementById("menuSave")!.addEventListener("click", save)
  document.getElementById("menuExportPng")!.addEventListener("click", async _ => {
    downloadBlob(await mainCanvas.getPng())
  })
  document.getElementById("menuExportJson")!.addEventListener("click", async _ => {
    downloadBlob(new Blob([JSON.stringify(mainCanvas.getJson())], { type: 'application/json' }))
  })
  const apiAddressInput = (document.getElementById("api-address")) as HTMLInputElement
  apiAddressInput.value = await store.getConfigValue("api-address") || ""
  document.getElementById("menuExportAPI")!.addEventListener("click", async e => {
    const apiAddress = apiAddressInput.value
    if (!apiAddress) {
      sendToast("アドレスが設定されていません。", "error")
      return
    }
    try {
      currentImgId = await saveImage();
      (e.target as HTMLButtonElement).disabled = true
      const image = await store.getImage(currentImgId)
      const filenName = image
        ? image.name
        : `${new Date().toLocaleDateString('sv-SE').replaceAll('-', '')}.png`
      const ret = await uploadBlob(apiAddress, filenName, await mainCanvas.getPng())
      if (ret.status === "success") {
        sendToast("サーバーに保存しました", "success")
      } else if (ret.message) {
        sendToast(`Error:${ret.message}`, "error")
      } else {
        sendToast(`Error`, "error")
      }
    } catch (error) {
      sendToast(`Error:${error}`, "error")
    } finally {
      (e.target as HTMLButtonElement).disabled = false
    }
  })
  /// Config
  document.getElementById("menuConfigSave")!.addEventListener("click", async _ => {
    store.setConfigValue("api-address", apiAddressInput.value)
  })
  //
  const saveImage = async () => {
    const json = mainCanvas.getJson()
    return json.stroke.length === 0 && currentImgId.length === 0
      ? currentImgId
      : await gallery.setImage(currentImgId, json.stroke, json.size)
  }
  const createNewImage = async () => {
    const emptyImageData = await gallery.addEmptyImage(1764, 2508)
    if (emptyImageData) {
      currentImgId = emptyImageData.id
      mainCanvas.setStrokes([], emptyImageData.img)
    }
  }
  // components
  /// FilterSetting
  await customElements.whenDefined('filter-setting')
  const filterSetting = document.getElementById("filterSetting") as FilterSetting
  mainCanvas.setPointer(await filterSetting.getPointer())
  filterSetting.addEventListener("pointer-change", (e: Event) => {
    mainCanvas.setPointer((e as CustomEvent<{ pointer: StabilizedPointer }>).detail.pointer)
  })
  /// ImageGallery
  await customElements.whenDefined('image-gallery')
  const gallery = document.getElementById('myGallery')! as ImageGallery
  gallery.addEventListener('image-remove', async (e) => {
    const imageData = (e as CustomEvent<{ id: string, deletedAt: number, src: string, deleteType: string }>).detail
    if (imageData.id === currentImgId) {
      currentImgId = ""
    }
  })
  gallery.addEventListener('image-select', async (e) => {
    const newId = await saveImage()
    const imageData = (e as CustomEvent<{ id: string, deletedAt: number, src: string, img: Size }>).detail
    if (imageData.deletedAt) {
      return
    }
    currentImgId = imageData.id
    if (newId === imageData.id) {
      return
    }
    try {
      const data = await extractJsonFromImgSrcPng(imageData.src)
      if (data) {
        mainCanvas.setStrokes(data.stroke, data.size)
        return
      }
    } catch {

    }
    mainCanvas.setStrokes([], imageData.img)
  })
})()
