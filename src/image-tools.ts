const CHUNK_NAME = 'gzST'

export interface PenType {
    lineWidth: number
    color: string
    globalCompositeOperation: GlobalCompositeOperation
    font?: { name: string, size: number }
}

export interface Size {
    width: number
    height: number
}
export interface Point {
    x: number
    y: number
}
export interface PenStroke {
    points: Point[]
    pen: PenType
    originalStroke?: PenStroke
    groupId?: string
    text?: string
}

export async function injectJsonToPng(canvas: HTMLCanvasElement, jsonData: {}): Promise<Blob | null> {
    const jsonString = JSON.stringify(jsonData);
    const jsonBuffer = new TextEncoder().encode(jsonString);

    // 1. JSONをGzip圧縮
    const compressionStream = new Blob([jsonBuffer]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressedBuffer = await new Response(compressionStream).arrayBuffer();
    const compressedBytes = new Uint8Array(compressedBuffer);

    // 2. CanvasをBlobにしてからArrayBufferを取得
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
        return null
    }
    const originalBuffer = await blob.arrayBuffer();
    const view = new Uint8Array(originalBuffer);

    // IENDチャンク（最後の12バイト）の直前を探す
    const iendOffset = originalBuffer.byteLength - 12;
    const prefix = originalBuffer.slice(0, iendOffset);
    const suffix = originalBuffer.slice(iendOffset);

    // 3. カスタムチャンクの作成 (タイプ名: CHUNK_NAME - 非臨界、プライベート、予約済み、コピー可能)
    const type = new TextEncoder().encode(CHUNK_NAME);
    const chunkLength = compressedBytes.length;
    const chunkFull = new Uint8Array(4 + 4 + chunkLength + 4);
    const chunkView = new DataView(chunkFull.buffer);

    chunkView.setUint32(0, chunkLength); // データ長
    chunkFull.set(type, 4);              // チャンクタイプ
    chunkFull.set(compressedBytes, 8);   // 圧縮データ

    // CRC計算 (タイプとデータに対して)
    const crc = calculateCrc32(chunkFull.subarray(4, 8 + chunkLength));
    chunkView.setUint32(8 + chunkLength, crc);

    // 4. 新しいPNGを組み立て
    return new Blob([prefix, chunkFull, suffix], { type: 'image/png' });
}

let _crcTable: number[] | null = null
// CRC32計算用テーブルと関数
function calculateCrc32(data: Uint8Array<ArrayBuffer>) {
    let crc = 0 ^ -1;
    const table = _crcTable || (_crcTable = (() => {
        const t = [];
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            t[i] = c;
        }
        return t;
    })());
    for (let i = 0; i < data.length; i++) {
        crc = (crc >>> 8) ^ table[(crc ^ data[i]) & 0xFF];
    }
    return (crc ^ -1) >>> 0;
}

export async function extractJsonFromFilePng(file: File) {
    return extractJsonFromPng(await file.arrayBuffer())
}

export async function extractJsonFromImgSrcPng(src: string) {
    const rawBase64 = src.split(',')[1] || src
    const binaryString = atob(rawBase64)
    const len = binaryString.length
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return extractJsonFromPng(bytes.buffer);
}

export async function extractJsonFromPng(arrayBuffer: ArrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder();

    // 1. PNG署名のチェック (最初の8バイト)
    // 0x89 50 4E 47 0D 0A 1A 0A
    if (view.getUint32(0) !== 0x89504E47) {
        throw new Error(`有効なPNGファイルではありません。${view.getUint32(0)}`);
    }

    let offset = 8; // 署名の後からスタート

    // 2. チャンクをループで回す
    while (offset < view.byteLength) {
        // チャンクのデータ長 (4バイト)
        const length = view.getUint32(offset);
        // チャンクの種類 (4バイト)
        const type = decoder.decode(new Uint8Array(arrayBuffer, offset + 4, 4));

        // 3. CHUNK_NAME チャンクを見つけたら解析
        if (type === CHUNK_NAME) {
            const compressedData = new Uint8Array(arrayBuffer, offset + 8, length);

            // 1. Gzip解凍 (DecompressionStream)
            const decompressionStream = new Blob([compressedData]).stream().pipeThrough(new DecompressionStream('gzip'));
            const decompressedBuffer = await new Response(decompressionStream).arrayBuffer();

            // 2. JSONパース
            const jsonString = new TextDecoder().decode(decompressedBuffer);
            return JSON.parse(jsonString);
        }

        // 4. 次のチャンクへ移動
        // 現在のオフセット + 長さ(4) + タイプ(4) + データ本体(length) + CRC(4)
        offset += 4 + 4 + length + 4;

        // IEND（終端）チャンクに達したら終了
        if (type === "IEND") break;
    }

    return null; // 見つからなかった場合
}

export function drawLine(ctx: CanvasRenderingContext2D, scale: number, offsetPoint: Point, points: Point[], pen: PenType) {
    const color = pen.color
    const lineWidth = pen.lineWidth ?? 2
    const globalCompositeOperation = pen.globalCompositeOperation || 'source-over'
    if (lineWidth <= 0 || points.length < 1) {
        return
    }
    ctx.beginPath()
    ctx.globalCompositeOperation = globalCompositeOperation
    if (points.length === 1) {
        ctx.fillStyle = color
        ctx.arc((points[0].x + offsetPoint.x) * scale, (points[0].y + offsetPoint.y) * scale, lineWidth * scale / 2, 0, Math.PI * 2)
        ctx.fill()
    } else {
        ctx.strokeStyle = color
        ctx.lineWidth = Math.max(lineWidth * scale, 1)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.moveTo((points[0].x + offsetPoint.x) * scale, (points[0].y + offsetPoint.y) * scale)
        for (let i = 1; i < points.length; i++) {
            ctx.lineTo((points[i].x + offsetPoint.x) * scale, (points[i].y + offsetPoint.y) * scale)
        }
        ctx.stroke()
    }
}

export function drawText(ctx: CanvasRenderingContext2D, scale: number, offsetPoint: Point, text: string | null | undefined, point: Point, pen: PenType) {
    if (!pen.font || !text || text.length === 0) {
        return;
    }
    ctx.globalCompositeOperation = 'source-over' // 直前の描画（消しゴム等）のモードを引き継がない
    ctx.font = `${pen.font.size * scale}px ${pen.font.name}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = pen.color;
    ctx.fillText(text, (point.x + offsetPoint.x) * scale, (point.y + offsetPoint.y) * scale);
}

export function strokeToPng(completedStrokes: PenStroke[], canvasRect: Size) {
    return stretchStrokeToPng(1, completedStrokes, canvasRect)
}

const _originPoint = { x: 0, y: 0 };

export function stretchStrokeToPng(scale: number, completedStrokes: PenStroke[], canvasRect: Size) {
    const elCanvas = document.createElement("canvas")
    elCanvas.width = canvasRect.width * scale
    elCanvas.height = canvasRect.height * scale
    const ctx = elCanvas.getContext('2d') as CanvasRenderingContext2D
    for (const stroke of completedStrokes) {
        if (stroke.text) {
            drawText(ctx, scale, _originPoint, stroke.text, stroke.points[0], stroke.pen)
        } else {
            drawLine(ctx, scale, _originPoint, stroke.points, stroke.pen)
        }
    }
    return injectJsonToPng(elCanvas, {
        stroke: completedStrokes,
        size: { width: canvasRect.width, height: canvasRect.height }
    })
}

export function strokeInvertToPng(completedStrokes: PenStroke[], canvasRect: Size) {
    const elCanvas = document.createElement("canvas")
    elCanvas.width = canvasRect.width
    elCanvas.height = canvasRect.height
    const ctx = elCanvas.getContext('2d') as CanvasRenderingContext2D
    ctx.rect(0, 0, canvasRect.width, canvasRect.height)
    ctx.fillStyle = "black"
    ctx.fill()
    for (const stroke of completedStrokes) {
        if (stroke.text) {
            drawText(ctx, 1, _originPoint, stroke.text, stroke.points[0], stroke.pen)
        } else {
            drawLine(ctx, 1, _originPoint, stroke.points, stroke.pen)
        }
    }
    ctx.save()
    ctx.globalCompositeOperation = "difference"
    ctx.fillStyle = "white" // 白で差分を取ると色が反転する
    ctx.fillRect(0, 0, canvasRect.width, canvasRect.height)
    ctx.restore()
    return injectJsonToPng(elCanvas, {
        stroke: completedStrokes,
        size: { width: canvasRect.width, height: canvasRect.height }
    })
}
