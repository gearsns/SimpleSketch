import { AutoShape, getDistance } from './auto-shape'
import { drawLine, strokeInvertToPng, PenType, PenStroke, Point, Size, drawText } from './image-tools'
import {
    StabilizedPointer,
    PointerPoint
} from '@stroke-stabilizer/core'

type Listener<T> = (data: T) => void;

const penTypes: { [key: string]: PenType } = {
    "pen": { lineWidth: 2, color: 'white', globalCompositeOperation: 'source-over' },
    "eraser": { lineWidth: 15, color: 'white', globalCompositeOperation: 'destination-out' },
    "text": { lineWidth: 2, color: 'white', globalCompositeOperation: 'source-over', font: { name: "Kosugi Maru", size: 40 } },
} as const

// 履歴に積むアクションの定義
type DrawAction =
    | { type: 'DRAW'; stroke: PenStroke }
    | { type: 'CLEAR'; savedStrokes: PenStroke[] }

const autoShape = new AutoShape()

const LONG_PRESS_TIME = 1000 // 長押しと判定する時間（ミリ秒）
const ALLOWED_MOVE = 1     // 遊び（1px以内なら動いてもOK）

export function createMainCanvas(id: string) {
    const canvas: HTMLCanvasElement = document.getElementById(id)! as HTMLCanvasElement
    const ctx: CanvasRenderingContext2D = canvas.getContext('2d')!
    const canvasRect: DOMRect = canvas.getBoundingClientRect()
    const canvasArea: HTMLElement = canvas.parentElement!

    canvas.width = canvasRect.width
    canvas.height = canvasRect.height

    const canvasAreaRect = canvasArea.getBoundingClientRect()
    const gap = {
        width: canvasAreaRect.left * 2,
        height: canvasAreaRect.top + canvasAreaRect.left
    }
    canvasArea.style.maxHeight = `calc(100dvh - ${gap.height}px)`

    const changeScaleListeners = new Set<Listener<number>>()
    const changeStrokeListeners = new Set<Listener<void>>()

    let selectedPen = penTypes.pen
    let currentPen = penTypes.pen
    let pointer: StabilizedPointer | null = null
    let isUsePen: boolean = true // Penを使うので指での描画は禁止
    let isUseTouch: boolean = true // 指(touch)を使う
    // Size
    let scale = 1
    let offsetPoint: Point = { x: 0, y: 0 }
    // Stroke
    let completedStrokes: PenStroke[] = []
    let undoStack: DrawAction[] = []
    let redoStack: DrawAction[] = []
    // Drawing
    let isDrawing = false
    let isSpacePressed = false
    let canvasMovePos: { clientX: number, clientY: number } | null = null
    let rawPoints: PointerPoint[] = []
    let lastRawPoint: Point | null = null
    let stabilizedPoints: PointerPoint[] = []
    let prevDiff = -1
    let evCache: PointerEvent[] = []
    let timer: number | undefined = undefined
    let animationId: number | null = null

    const self: any = {
        canvas: canvas,
        canvasRect: canvasRect,
        // Event
        onChangeScale: (callback: Listener<number>) => {
            changeScaleListeners.add(callback)
        },
        onChangeStroke: (callback: Listener<void>) => {
            changeStrokeListeners.add(callback)
        },
        // Draw
        setPointer: (p: StabilizedPointer) => {
            pointer = p
        },
        redraw: () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height)
            /*
            ctx.font = `${32 * scale}px "Kosugi Maru"`
            ctx.textBaseline = 'top';
            ctx.letterSpacing = '2.25px'
            ctx.fillStyle = 'white';
            ctx.fillText('2026/02/22(日)', (offsetPoint.x + 1) * scale, (offsetPoint.y + 36) * scale);
            */
            // Draw completed strokes
            drawStrokes()
            const offsetScalePoint = { x: offsetPoint.x * scale, y: offsetPoint.y * scale }
            // Draw current stroke
            drawLine(ctx, 1, offsetScalePoint, stabilizedPoints, { ...currentPen, lineWidth: currentPen.lineWidth * scale })
            // Draw catch-up line (blue) fro m last stabilized point to current raw position
            if (isDrawing && lastRawPoint && stabilizedPoints.length > 0) {
                const lastStabilized = stabilizedPoints[stabilizedPoints.length - 1]
                ctx.beginPath()
                ctx.strokeStyle = '#60a5fa' // blue
                ctx.lineWidth = currentPen.lineWidth * scale
                ctx.globalCompositeOperation = currentPen.globalCompositeOperation
                ctx.lineCap = 'round'
                ctx.setLineDash([4, 4])
                ctx.moveTo(lastStabilized.x + offsetScalePoint.x, lastStabilized.y + offsetScalePoint.y)
                ctx.lineTo(lastRawPoint.x + offsetScalePoint.x, lastRawPoint.y + offsetScalePoint.y)
                ctx.stroke()
                ctx.setLineDash([])
            }
        },
        /// Stroke
        setStrokes: (strokes: PenStroke[], size: Size) => {
            completedStrokes = strokes
            undoStack = []
            redoStack = []
            for (const stroke of strokes) {
                undoStack.push({ type: 'DRAW', stroke: stroke })
            }
            canvasRect.width = size.width
            canvasRect.height = size.height
            self.setScale(1)
            changeStrokeListeners.forEach((callback) => callback())
        },
        addGroupStrokes: (strokes: PenStroke[]) => {
            redoStack = []; // 新しい操作なのでredoはクリア
            const id = crypto.randomUUID()
            for (const stroke of strokes) {
                stroke.groupId = id;
                undoStack.push({ type: 'DRAW', stroke })
                completedStrokes.push(stroke);
            }
            self.redraw();
            changeStrokeListeners.forEach((callback) => callback())
        },
        /// Clear
        clear: () => {
            if (completedStrokes.length === 0) {
                return
            }
            undoStack.push({ type: 'CLEAR', savedStrokes: [...completedStrokes] })
            ctx.clearRect(0, 0, canvas.width, canvas.height)
            completedStrokes = []
            stabilizedPoints = []
            redoStack = []
            clearRawPoint()
            changeStrokeListeners.forEach((callback) => callback())
        },
        // Scale
        addScale: (s: number) => {
            self.setScale(s * scale)
        },
        setScale: (s: number) => {
            scale = Math.min(Math.max(s, 25 / 100), 4)
            const width = Math.min(window.innerWidth - gap.width, canvasRect.width * scale)
            const height = Math.min(window.innerHeight - gap.height, canvasRect.height * scale)
            canvas.width = width
            canvas.height = height
            canvas.style.width = width + "px"
            canvas.style.height = height + "px"
            fitOffsetPos()
            self.redraw()
            changeScaleListeners.forEach((callback) => callback(scale))
            return scale
        },
        // export
        getJson: (): { stroke: PenStroke[], size: Size } => {
            return {
                stroke: completedStrokes,
                size: { width: canvasRect.width, height: canvasRect.height }
            }
        },
        getPng: async () => strokeInvertToPng(completedStrokes, canvasRect),
        // function
        canUndo: () => undoStack.length > 0,
        canRedo: () => redoStack.length > 0,
        unDo: () => {
            const action = undoStack.pop()
            if (!action) {
                return
            }
            redoStack.push(action)
            if (action.type === "DRAW") {
                completedStrokes.pop()
                if (action.stroke.groupId) {
                    while (undoStack.length > 0) {
                        const nextAction = undoStack.at(-1);
                        if (nextAction?.type === "DRAW" && nextAction.stroke.groupId === action.stroke.groupId) {
                            const groupPart = undoStack.pop()!;
                            redoStack.push(groupPart);
                            completedStrokes.pop();
                        } else {
                            break;
                        }
                    }
                }
                const prevAction = undoStack.at(-1)
                if (prevAction?.type === "DRAW" && action.stroke.originalStroke === prevAction.stroke) {
                    completedStrokes.push(prevAction.stroke)
                }
            } else if (action.type === "CLEAR") {
                completedStrokes = [...action.savedStrokes]
            }
            self.redraw()
            changeStrokeListeners.forEach((callback) => callback())
        },
        reDo: () => {
            const action = redoStack.pop()
            if (!action) {
                return
            }
            undoStack.push(action)
            if (action.type === 'DRAW') {
                if (action.stroke.originalStroke) { // 自動補正前データを捨てる
                    completedStrokes.pop()
                }
                completedStrokes.push(action.stroke)
                if (action.stroke.groupId) {
                    while (redoStack.length > 0) {
                        const nextAction = redoStack.at(-1);
                        if (nextAction?.type === "DRAW" && nextAction.stroke.groupId === action.stroke.groupId) {
                            const groupPart = redoStack.pop()!;
                            undoStack.push(groupPart);
                            completedStrokes.push((groupPart as Extract<DrawAction, { type: 'DRAW' }>).stroke);
                        } else {
                            break;
                        }
                    }
                }
            } else if (action.type === "CLEAR") {
                completedStrokes = []
            }
            self.redraw()
            changeStrokeListeners.forEach((callback) => callback())
        }
    }

    const setMovePos = (e: PointerEvent) => {
        canvasMovePos = e
        lastRawPoint = event2Point(e)
    }
    const clearMovePos = () => {
        canvasMovePos = null
        isDrawing = false
        cancelRedrawRequest()
    }
    const animationLoop = () => {
        if (!isDrawing) {
            animationId = null
            return
        }
        self.redraw()
        animationId = requestAnimationFrame(animationLoop)
    }
    const redrawRequest = () => {
        if (!animationId) {
            animationId = requestAnimationFrame(animationLoop)
        }
    }
    const drawStrokes = () => {
        for (const stroke of completedStrokes) {
            if (stroke.text) {
                drawText(ctx, scale, offsetPoint, stroke.text, stroke.points[0], stroke.pen)
            } else {
                drawLine(ctx, scale, offsetPoint, stroke.points, stroke.pen)
            }
        }
    }
    const fitOffsetPos = (x: number = offsetPoint.x, y: number = offsetPoint.y) => {
        offsetPoint.x = Math.max(Math.min(x, 0), canvasArea.clientWidth / scale - canvasRect.width)
        offsetPoint.y = Math.max(Math.min(y, 0), canvasArea.clientHeight / scale - canvasRect.height)
    }
    const convertScalePoints = (points: Point[]) => {
        for (const point of points) {
            point.x /= scale
            point.y /= scale
        }
        return points
    }
    const addStroke = (points: Point[], orgPoints: Point[] | undefined = undefined) => {
        const pen_stroke: PenStroke = {
            points: convertScalePoints(points),
            pen: structuredClone(currentPen)
        }
        if (orgPoints) {
            const org_pen_stroke: PenStroke = {
                points: convertScalePoints(orgPoints),
                pen: structuredClone(currentPen)
            }
            pen_stroke.originalStroke = org_pen_stroke
            undoStack.push({ type: 'DRAW', stroke: org_pen_stroke })
        }
        completedStrokes.push(pen_stroke)
        undoStack.push({ type: 'DRAW', stroke: pen_stroke })
        redoStack = []
    }
    const addAutoShapeStroke = (smoothedPoints: Point[]) => {
        if (rawPoints.length > 0 || smoothedPoints.length > 0) {
            const newSmoothedPoints = autoShape.Recognize(rawPoints, smoothedPoints)
            newSmoothedPoints
                ? addStroke(newSmoothedPoints, smoothedPoints)
                : addStroke(smoothedPoints)
        }
    }
    const clearRawPoint = () => {
        rawPoints = []
        lastRawPoint = null
        stabilizedPoints = []
    }
    const addRawPointFromEvent = (e: PointerEvent) => {
        const point = event2Point(e)
        lastRawPoint = point
        rawPoints.push(point)
        const stabilized = pointer?.process(point)
        if (stabilized) {
            stabilizedPoints.push(stabilized)
        }
    }
    const cancelRedrawRequest = () => {
        if (animationId) {
            cancelAnimationFrame(animationId)
            animationId = null
        }
    }
    const event2Point = (e: PointerEvent) => {
        return {
            x: e.offsetX - offsetPoint.x * scale,
            y: e.offsetY - offsetPoint.y * scale,
            pressure: e.pressure,
            timestamp: e.timeStamp,
        }
    }
    const setSpacePressed = (press: boolean) => {
        isSpacePressed = press
        if (press) {
            canvas.classList.add('can-grab')
        } else {
            canvas.classList.remove('can-grab', 'grabbing')
        }
    }
    //
    const canvasPan = (e: { clientX: number, clientY: number }) => {
        if (canvasMovePos) {
            fitOffsetPos(
                offsetPoint.x + (e.clientX - canvasMovePos.clientX) / scale,
                offsetPoint.y + (e.clientY - canvasMovePos.clientY) / scale,
            )
            canvasMovePos = e
            self.redraw()
            return true
        }
        return false
    }
    const touchScale = (e: PointerEvent) => {
        // キャッシュ内でこのイベントを見つけ、このイベントの記録を更新します
        const index = evCache.findIndex((cachedEv: PointerEvent) => cachedEv.pointerId === e.pointerId)
        if (index < 0) {
            return
        }
        evCache[index] = e
        // ポインターが 2 つダウンしている場合は、ピンチジェスチャーを確認します
        if (evCache.length === 2) {
            // 2 つのポインター間の距離を計算
            const p1 = evCache[0]
            const p2 = evCache[1]
            const curDiff = getDistance(
                { x: p1.clientX, y: p1.clientY },
                { x: p2.clientX, y: p2.clientY }
            )
            const centerX = (p1.offsetX + p2.offsetX) / 2
            const centerY = (p1.offsetY + p2.offsetY) / 2
            if (prevDiff > 0) {
                if (curDiff > prevDiff) {
                    // 2 つのポインター間の距離が増えた
                    const new_scale = scale + 0.01
                    const offsetScale = 1 / scale - 1 / new_scale
                    offsetPoint.x -= centerX * offsetScale
                    offsetPoint.y -= centerY * offsetScale
                    self.setScale(new_scale)
                }
                if (curDiff < prevDiff) {
                    // 2 つのポインター間の距離が減った
                    const new_scale = scale - 0.01
                    const offsetScale = 1 / scale - 1 / new_scale
                    offsetPoint.x -= centerX * offsetScale
                    offsetPoint.y -= centerY * offsetScale
                    self.setScale(new_scale)
                }
            }
            // 次の移動イベントのために距離をキャッシュします
            prevDiff = curDiff;
        } else if (evCache.length === 1) {
            // pan
            canvasPan(e)
        }
    }
    const cancelPointerMove = (e: PointerEvent) => {
        removeEvent(e)
        // ポインター数が2未満の場合は、以前の距離をリセットします
        if (evCache.length < 2) {
            prevDiff = -1
        }
    }
    const changeShape = () => {
        if (!isDrawing) return
        clearMovePos()
        if (pointer) {
            addAutoShapeStroke(pointer.finish())
        }
        clearRawPoint()
        self.redraw()
        changeStrokeListeners.forEach((callback) => callback())
    }
    const wheelScroll = (dir: boolean, x: number, y: number) => {
        const new_scale = scale + 0.1 * (dir ? 1 : -1)
        const offsetScale = 1 / scale - 1 / new_scale
        offsetPoint.x -= x * offsetScale
        offsetPoint.y -= y * offsetScale
        self.setScale(new_scale)
    }
    const removeEvent = (ev: PointerEvent) => {
        // このイベントをターゲットのキャッシュから削除する
        const index = evCache.findIndex((cachedEv: PointerEvent) => cachedEv.pointerId === ev.pointerId)
        if (index >= 0) {
            evCache.splice(index, 1);
        }
    }
    const startTimer = () => {
        clearTimeout(timer) // 既存のタイマーがあれば破棄
        timer = setTimeout(() => {
            changeShape()
        }, LONG_PRESS_TIME)
    }
    // Event
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space') {
            setSpacePressed(true)
            // スペースキーによるデフォルトのページスクロールを防止
            if (e.target === document.body || e.target === canvas) {
                e.preventDefault()
            }
        }
    })
    window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
            setSpacePressed(false)
        }
    })
    /// Invoker Commands
    document.querySelectorAll(`input[type=checkbox][commandfor=${id}], input[type=radio][commandfor=${id}]`).forEach(element => {
        const input = element as HTMLInputElement
        const command = input.getAttribute("command")
        if (command === "--use-pen") {
            isUsePen = input.checked === true
        } else if (command === "--use-touch") {
            isUseTouch = input.checked === true
        } else if (command === "--pen-type-pen" && input.checked) {
            selectedPen = penTypes.pen
        } else if (command === "--pen-type-eraser" && input.checked) {
            selectedPen = penTypes.eraser
        }
        input.addEventListener("change", e => {
            canvas.dispatchEvent(Object.assign(new Event('command', { bubbles: true }), {
                command: command, source: input,
            }))
        })
    })
    canvas.addEventListener("command", async (e: CommandEvent) => {
        if (e.command === "--undo") {
            self.unDo()
        } else if (e.command === "--redo") {
            self.reDo()
        } else if (e.command === "--zoom-out") {
            self.addScale(1 / 2)
        } else if (e.command === "--zoom-in") {
            self.addScale(2)
        } else if (e.command === "--zoom-reset") {
            self.setScale(1)
        } else if (e.command === "--clear") {
            self.clear()
        } else if (e.command === "--text-today") {
            const now = new Date();
            const y = now.getFullYear();
            const m = String(now.getMonth() + 1).padStart(2, '0'); // 月は0から始まるので+1
            const d = String(now.getDate()).padStart(2, '0');
            // 曜日の配列を作成
            const dayOfWeek = ['日', '月', '火', '水', '木', '金', '土'];
            const w = dayOfWeek[now.getDay()];
            const stroke: PenStroke = { points: [{ x: 0, y: 0 }], pen: penTypes.text, text: `${y}/${m}/${d}(${w})` };
            completedStrokes.push(stroke);
            undoStack.push({ type: 'DRAW', stroke: stroke });
            redoStack = [];
            self.redraw();
            //const strokes = await string2Strokes(`${y}/${m}/${d}(${w})`, 5, 12, 1);
            //self.addGroupStrokes(strokes)
        } else if (e.command === "--use-pen") {
            const input = e.source as HTMLInputElement
            if (input.type === "checkbox") {
                isUsePen = input.checked === true
            } else {
                isUsePen = true
            }
        } else if (e.command === "--use-touch") {
            const input = e.source as HTMLInputElement
            if (input.type === "checkbox") {
                isUseTouch = input.checked === true
            } else {
                isUseTouch = true
            }
        } else if (e.command === "--pen-type-pen") {
            selectedPen = penTypes.pen
        } else if (e.command === "--pen-type-eraser") {
            selectedPen = penTypes.eraser
        }
    })
    /// Size
    window.addEventListener('resize', e => self.addScale(1))
    canvas.addEventListener('wheel', (e: WheelEvent) => {
        wheelScroll(e.deltaY < 0, e.offsetX, e.offsetY)
    }, { passive: false })
    /// Draw
    canvas.addEventListener('touchstart', (e) => {
        e.preventDefault()
    }, { passive: false })
    canvas.addEventListener('touchend', (e) => {
        e.preventDefault()
    }, { passive: false })
    canvas.addEventListener('pointerleave', e => {
        cancelPointerMove(e)
        clearMovePos()
        clearRawPoint()
        e.preventDefault()
    })
    canvas.addEventListener('pointercancel', cancelPointerMove)
    canvas.addEventListener('pointerout', cancelPointerMove)
    canvas.addEventListener('pointerup', e => {
        cancelPointerMove(e)
        if (!isDrawing) {
            return
        }
        clearMovePos()
        const points = pointer?.finish()
        if (points && (rawPoints.length > 0 || points.length > 0)) {
            addStroke(points)
        }
        clearRawPoint()
        self.redraw()
        changeStrokeListeners.forEach((callback) => callback())
        e.preventDefault()
    })
    canvas.addEventListener('pointerdown', e => {
        isDrawing = true
        currentPen = selectedPen
        canvas.focus()
        if (!isUseTouch && e.pointerType === "touch") {
            isDrawing = false
            return
        } else if (e.pointerType === "mouse") {
            if (isSpacePressed || e.shiftKey || e.button === 1) {
                setMovePos(e)
                e.preventDefault()
                return
            } else if (e.button !== 0) {
                isDrawing = false
                return
            }
        } else if (isUsePen && e.pointerType === "touch") {
            if (e.width * e.height > 100 * 100) {
                // 手のひら？
                isDrawing = false
                return
            }
            setMovePos(e)
            evCache.push(e)
            e.preventDefault()
            return
        } else if (e.pointerType === 'pen') {
            // 消しゴム属性
            if (e.button === 32 || e.button === 5) {
                currentPen = penTypes.eraser
            }
        }
        canvas.setPointerCapture(e.pointerId)

        startTimer()
        pointer?.reset()

        clearRawPoint()
        addRawPointFromEvent(e)

        // Start animation loop
        redrawRequest()
        e.preventDefault()
    })
    canvas.addEventListener('pointermove', e => {
        if (!isDrawing) return
        if (isUsePen && e.pointerType === "touch") {
            touchScale(e)
            e.preventDefault()
            return
        }
        evCache.splice(0)
        if (isUseTouch && canvasPan(e)) {
            return
        }

        const distance = getDistance(lastRawPoint!, event2Point(e))
        // Use getCoalescedEvents() to get all points between frames
        const coalescedEvents = e.getCoalescedEvents?.() ?? [e]
        for (const ce of coalescedEvents) {
            addRawPointFromEvent(ce)
        }
        // 押されている最中に動いたら、タイマーをリセット（やり直し）
        // もし「少しでも動いたら無効」にしたいなら、単に clearTimeout(timer) のみにします
        if (distance > ALLOWED_MOVE && timer) {
            startTimer()
        }
        e.preventDefault()
    })

    document.fonts.load('1em "Kosugi Maru"').then(() => {
        self.redraw();
    });

    return self
}