import { add } from "dexie"

const mimeToExt: Record<string, string> = {
    "image/png": "png",
    "application/json": "json",
} as const

export const downloadBlob = (blob: Blob) => {
    const ext = mimeToExt[blob.type] || "png"
    const url = URL.createObjectURL(blob)
    Object.assign(document.createElement("a"), {
        href: url,
        download: `${new Date().toLocaleDateString('sv-SE').replaceAll('-', '')}.${ext}`,
    }).click()
    URL.revokeObjectURL(url)
}

export const uploadBlob = async (address: string, fileName: string, blob: Blob) => {
    const base64Data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve((reader.result as string).split(',')[1])
        reader.onerror = (error) => reject(error)
        reader.readAsDataURL(blob)
    })
    try {
        const response = await fetch(address, {
            method: "POST",
            body: JSON.stringify({
                blob: base64Data,
                name: fileName,
                type: blob.type,
            }),
        })
        return await response.json()
    } catch (e) {
        console.error("Error:", e)
        return {"status": "error"}
    }
}