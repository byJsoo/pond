/** Shared proof-capture contracts. Adapter implementations own app lifecycle and input; proofkit owns deterministic media composition. */

export interface Size {
  width: number
  height: number
}

export interface Rect extends Size {
  x: number
  y: number
}

export interface CanvasSize extends Size {
  fps?: number
}

export interface FrameLayout {
  canvas: Size
  content: Size
  crop: Rect
  rect: Rect
  visible: Rect
  source: Rect
  scale: number
  radius: number
  x: number
  y: number
  width: number
  height: number
}

export interface ChromeOptions {
  theme?: 'light' | 'dark'
  wallpaper?: string | null
  radius?: number
  chrome?: boolean
  bare?: boolean
  lights?: { x: number; y: number } | null
  wallpaperBlur?: number
  edgeOpacity?: number
  lightColors?: Array<[fill: string, rim: string]>
  shadow?: {
    nearDy?: number
    nearBlur?: number
    nearOpacity?: number
    farDy?: number
    farBlur?: number
    farOpacity?: number
  }
}

export interface ComposeStillOptions extends ChromeOptions {
  content: Size
  crop?: Partial<Rect>
  canvas?: Size
}

export interface ComposeStillResult {
  image: Buffer
  layout: FrameLayout
  crop: Rect
}

export interface VideoAssetsOptions extends ChromeOptions {
  content: Size
  crop?: Partial<Rect>
  canvas?: Size
  fps?: number
}

export interface VideoAssets {
  layout: FrameLayout
  crop: Rect
  basePath: string
  coverPath: string
  fps: number
}

export interface ScenarioContext {
  eval(source: string, ...args: unknown[]): Promise<unknown>
  wait(ms: number): Promise<void>
  waitFor(selector: string, timeout?: number): Promise<unknown>
  navigate(target: string): Promise<unknown>
  click(selector: string, options?: object): Promise<unknown>
  mouse(x: number, y: number, action?: string, options?: object): Promise<unknown>
  key(shortcut: string, options?: object): Promise<unknown>
  type(text: string, options?: object): Promise<unknown>
  drag(from: string | object, to: string | object, options?: object): Promise<unknown>
  shot(name: string, options?: object): Promise<string>
  record(name: string, action: () => Promise<void>, options?: object): Promise<string>
}

/**
 * Framework adapters are responsible for these app-specific operations. They are intentionally
 * outside proofkit's media core because Electron, Tauri and native apps cannot safely share one
 * lifecycle or window-control implementation.
 */
export interface ProofAdapter<Session = unknown> {
  launch(options: object): Promise<Session>
  dispose(session: Session): Promise<void>
  metrics(session: Session): Promise<Size & { dpr?: number }>
  captureStill(session: Session): Promise<Buffer>
  captureVideoFrame(session: Session, source: Rect): Promise<Buffer>
  createContext(session: Session, helpers: object): Promise<ScenarioContext> | ScenarioContext
}

export const AREA: { x: number; y: number; width: number }
export const DEFAULT_WALLPAPER: string | null
export const SCENARIO_CONTEXT_METHODS: string[]
export const STILL: Size
export const VIDEO: Size & { fps: number }

export function assertScenarioContext(context: unknown, label?: string): ScenarioContext
export function composePair(left: Buffer | string, right: Buffer | string, options?: { background?: string; channels?: 3 | 4 }): Promise<Buffer>
export function composeStill(input: Buffer | string, options: ComposeStillOptions): Promise<ComposeStillResult>
export function createLayers(layout: FrameLayout, options?: ChromeOptions): Promise<{ background: Buffer; cover: Buffer }>
export function extractCrop(input: Buffer | string, content: Size, crop: Partial<Rect> | undefined, outputWidth: number, outputHeight: number, format?: 'png' | 'raw'): Promise<Buffer>
export function extractVisible(input: Buffer | string, layout: FrameLayout, format?: 'png' | 'raw'): Promise<Buffer>
export function frameLayout(canvas: Size, content: Size, crop?: Partial<Rect>, radius?: number): FrameLayout
export function normalizeCrop(crop: Partial<Rect> | undefined, content: Size): Rect
export function pairImages(beforePath: string, afterPath: string, outputPath: string, options?: { background?: string; channels?: 3 | 4 }): Promise<void>
export function sourceCropBox(content: Size, crop: Partial<Rect> | undefined, sourceWidth: number, sourceHeight: number): { left: number; top: number; width: number; height: number }
export function wallpaperFor(width: number, height: number, file?: string | null, options?: { blur?: number }): Promise<Buffer>
export function writeVideoAssets(directory: string, options: VideoAssetsOptions): Promise<VideoAssets>

export interface EncodeFramedVideoOptions {
  input: string
  output: string
  basePath: string
  coverPath: string
  layout: FrameLayout
  fps?: number
  duration: number
  ffmpeg?: string
  preset?: string
  crf?: number
}

export interface RawVideoRecorderOptions {
  layout: FrameLayout
  directory: string
  fps?: number
  outputFps?: number
  bare?: boolean
  ffmpeg?: string
}

export interface RawVideoRecorder {
  rawPath: string
  write(bitmap: Buffer): Promise<void>
  finish(output: string, options?: ChromeOptions & { preset?: string; crf?: number }): Promise<void>
}

export function createRawVideoRecorder(options: RawVideoRecorderOptions): RawVideoRecorder
export function encodeFramedVideo(options: EncodeFramedVideoOptions): Promise<void>
export function ffmpegBinary(): string
