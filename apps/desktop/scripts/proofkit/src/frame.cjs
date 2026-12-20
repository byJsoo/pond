/** Composites raw window captures onto a deterministic wallpaper canvas framed like a macOS window. */
const { execFile, execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const { existsSync, statSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const sharp = require('sharp')

const STILL = { width: 2240, height: 1400 }
const VIDEO = { width: 1120, height: 700, fps: 30 }
const AREA = { x: 0.07, y: 0.113, width: 0.86 }
const DEFAULT_WALLPAPER = path.join(__dirname, '..', 'assets', 'tiburon-wallpaper.jpg')

const execFileAsync = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, (error, stdout, stderr) => error ? reject(Object.assign(error, { stderr })) : resolve({ stdout, stderr }))
})

const wallpaperCache = new Map()

const LIGHTS = [
  ['#ff5f57', '#e0443e'],
  ['#febc2e', '#d89e24'],
  ['#28c840', '#1dad2b'],
]

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function normalizeCrop(crop, content) {
  if (!crop) return { x: 0, y: 0, width: content.width, height: content.height }
  const width = clamp(crop.width ?? content.width, 1, content.width)
  const height = clamp(crop.height ?? width * content.height / content.width, 1, content.height)
  return {
    x: clamp(crop.x ?? 0, 0, Math.max(0, content.width - width)),
    y: clamp(crop.y ?? 0, 0, Math.max(0, content.height - height)),
    width,
    height,
  }
}

/** Returns the scaled full-window rect, the part visible on the canvas, and the matching source crop. */
function frameLayout(canvas, content, crop = normalizeCrop(undefined, content), radius = 12) {
  const normalized = normalizeCrop(crop, content)
  const area = {
    x: Math.round(canvas.width * AREA.x),
    y: Math.round(canvas.height * AREA.y),
    width: canvas.width - 2 * Math.round(canvas.width * AREA.x),
  }
  const scale = area.width / normalized.width
  const rect = {
    x: area.x - normalized.x * scale,
    y: area.y - normalized.y * scale,
    width: content.width * scale,
    height: content.height * scale,
  }
  const left = Math.max(0, Math.round(rect.x))
  const top = Math.max(0, Math.round(rect.y))
  const right = Math.min(canvas.width, Math.round(rect.x + rect.width))
  const bottom = Math.min(canvas.height, Math.round(rect.y + rect.height))
  if (right <= left || bottom <= top) throw new Error('Crop leaves no part of the window on the canvas')
  const visible = { x: left, y: top, width: right - left, height: bottom - top }
  const source = {
    x: (visible.x - rect.x) / scale,
    y: (visible.y - rect.y) / scale,
    width: visible.width / scale,
    height: visible.height / scale,
  }
  return {
    canvas,
    content,
    crop: normalized,
    rect,
    visible,
    source,
    scale,
    radius: radius * scale,
    x: visible.x,
    y: visible.y,
    width: visible.width,
    height: visible.height,
  }
}

function pixelBox(source, content, sourceWidth, sourceHeight) {
  const factor = sourceWidth / content.width
  const box = {
    left: clamp(Math.round(source.x * factor), 0, sourceWidth - 1),
    top: clamp(Math.round(source.y * factor), 0, sourceHeight - 1),
    width: clamp(Math.round(source.width * factor), 1, sourceWidth),
    height: clamp(Math.round(source.height * factor), 1, sourceHeight),
  }
  box.width = Math.min(box.width, sourceWidth - box.left)
  box.height = Math.min(box.height, sourceHeight - box.top)
  return box
}

function sourceCropBox(content, crop, sourceWidth, sourceHeight) {
  const normalized = normalizeCrop(crop, content)
  return pixelBox(normalized, content, sourceWidth, sourceHeight)
}

async function extractBox(input, box, outputWidth, outputHeight, format) {
  const image = sharp(input).extract(box).resize(outputWidth, outputHeight, { fit: 'fill', kernel: 'lanczos3' })
  return format === 'raw' ? image.ensureAlpha().raw().toBuffer() : image.png().toBuffer()
}

async function extractCrop(input, content, crop, outputWidth, outputHeight, format = 'png') {
  const metadata = await sharp(input).metadata()
  if (!metadata.width || !metadata.height) throw new Error('Captured image has no dimensions')
  return extractBox(input, sourceCropBox(content, crop, metadata.width, metadata.height), outputWidth, outputHeight, format)
}

async function extractVisible(input, layout, format = 'png') {
  const metadata = await sharp(input).metadata()
  if (!metadata.width || !metadata.height) throw new Error('Captured image has no dimensions')
  const box = pixelBox(layout.source, layout.content, metadata.width, metadata.height)
  return extractBox(input, box, layout.width, layout.height, format)
}

function roundedRect(rect, radius, attributes) {
  return `<rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" rx="${radius}" ry="${radius}" ${attributes}/>`
}

function roundedPath(rect, radius) {
  const { x, y, width, height } = rect
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  return [
    `M ${x + r} ${y}`,
    `H ${x + width - r}`,
    `A ${r} ${r} 0 0 1 ${x + width} ${y + r}`,
    `V ${y + height - r}`,
    `A ${r} ${r} 0 0 1 ${x + width - r} ${y + height}`,
    `H ${x + r}`,
    `A ${r} ${r} 0 0 1 ${x} ${y + height - r}`,
    `V ${y + r}`,
    `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
    'Z',
  ].join(' ')
}

function inset(rect, by) {
  return {
    x: rect.x + by,
    y: rect.y + by,
    width: rect.width - 2 * by,
    height: rect.height - 2 * by,
  }
}

function svg(canvas, body) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}">${body}</svg>`)
}

async function fallbackWallpaper(width, height) {
  const gradient = svg({ width, height }, `<defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
    <stop offset="0" stop-color="#786b84"/><stop offset="0.48" stop-color="#c9876c"/><stop offset="1" stop-color="#2f5f73"/>
  </linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/>`)
  return sharp(gradient).png().toBuffer()
}

function fileStamp(file) {
  try {
    return `${file}:${statSync(file).mtimeMs}`
  } catch {
    return file
  }
}

async function wallpaperInput(file) {
  if (!/\.hei[cf]$/i.test(file)) return file
  const key = createHash('sha256').update(fileStamp(file)).digest('hex').slice(0, 16)
  const output = path.join(os.tmpdir(), `proofkit-wallpaper-${key}.png`)
  if (!existsSync(output)) {
    await execFileAsync('sips', ['-s', 'format', 'png', file, '--out', output])
  }
  return output
}

async function wallpaperFor(width, height, file = DEFAULT_WALLPAPER, { blur = 1.1 } = {}) {
  file = file || DEFAULT_WALLPAPER
  const key = `${fileStamp(file)}:${width}x${height}:${blur}`
  if (!wallpaperCache.has(key)) {
    wallpaperCache.set(key, (async () => {
      try {
        const input = await wallpaperInput(file)
        return await sharp(input).resize(width, height, { fit: 'cover' }).blur(blur).png().toBuffer()
      } catch (error) {
        if (file !== DEFAULT_WALLPAPER) throw error
        return fallbackWallpaper(width, height)
      }
    })())
  }
  return wallpaperCache.get(key)
}

function shadowStyle(options = {}) {
  return {
    nearDy: 0.5,
    nearBlur: 2,
    nearOpacity: 0.24,
    farDy: 10,
    farBlur: 20,
    farOpacity: 0.28,
    ...options,
  }
}

/** Creates the static wallpaper/shadow layer and the transparent-inside window cover. */
async function createLayers(layout, {
  theme = 'light',
  wallpaper = DEFAULT_WALLPAPER,
  chrome = true,
  bare = false,
  lights,
  wallpaperBlur = 1.1,
  shadow,
  edgeOpacity,
  lightColors = LIGHTS,
} = {}) {
  const { canvas, rect, radius } = layout
  const unit = canvas.width / VIDEO.width
  const paper = await wallpaperFor(canvas.width, canvas.height, wallpaper, { blur: wallpaperBlur })
  const isBare = bare || chrome === false
  if (isBare) {
    return {
      background: await sharp(paper).png().toBuffer(),
      cover: await sharp(svg(canvas, '')).png().toBuffer(),
    }
  }

  const style = shadowStyle(shadow)
  const shadowSvg = (dy, blur, opacity, id) => {
    const silhouette = roundedRect({ ...rect, y: rect.y + dy * unit }, radius, `fill="#000" fill-opacity="${opacity}" filter="url(#${id})"`)
    return `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${canvas.width}" height="${canvas.height}"><feGaussianBlur stdDeviation="${blur * unit}"/></filter>${silhouette}`
  }
  const background = await sharp(paper).composite([
    { input: svg(canvas, shadowSvg(style.nearDy, style.nearBlur, style.nearOpacity, 'near') + shadowSvg(style.farDy, style.farBlur, style.farOpacity, 'far')) },
  ]).png().toBuffer()

  const outside = svg(canvas, `<path fill-rule="evenodd" fill="#fff" d="M0 0H${canvas.width}V${canvas.height}H0Z ${roundedPath(rect, radius)}"/>`)
  const lightEdgeOpacity = edgeOpacity ?? (theme === 'dark' ? undefined : 0.24)
  const edge = theme === 'dark'
    ? roundedRect(inset(rect, -unit / 2), radius + unit / 2, `fill="none" stroke="#000" stroke-opacity="0.55" stroke-width="${unit}"`) +
      roundedRect(inset(rect, unit / 2), radius - unit / 2, `fill="none" stroke="#fff" stroke-opacity="0.14" stroke-width="${unit}"`)
    : roundedRect(rect, radius, `fill="none" stroke="#000" stroke-opacity="${lightEdgeOpacity}" stroke-width="${unit}"`)

  const lightPosition = lights === undefined ? { x: 16, y: 15 } : lights
  const lightsSvg = lightPosition ? lightColors.map(([fill, rim], index) => {
    const cx = rect.x + (lightPosition.x + 7 + index * 20) * layout.scale
    const cy = rect.y + (lightPosition.y + 7) * layout.scale
    return `<circle cx="${cx}" cy="${cy}" r="${5.75 * layout.scale}" fill="${fill}" stroke="${rim}" stroke-width="${0.5 * layout.scale}"/>`
  }).join('') : ''

  const cover = await sharp(background)
    .ensureAlpha()
    .composite([
      { input: outside, blend: 'dest-in' },
      { input: svg(canvas, edge + lightsSvg) },
    ])
    .png()
    .toBuffer()
  return { background, cover }
}

async function composeStill(input, {
  content,
  crop,
  canvas = STILL,
  theme = 'light',
  wallpaper = DEFAULT_WALLPAPER,
  radius = 12,
  chrome = true,
  bare = false,
  lights,
  wallpaperBlur,
  shadow,
  edgeOpacity,
  lightColors,
} = {}) {
  if (!content) throw new Error('composeStill needs the logical content size')
  const normalized = normalizeCrop(crop, content)
  const layout = frameLayout(canvas, content, normalized, radius)
  const { background, cover } = await createLayers(layout, { theme, wallpaper, chrome, bare, lights, wallpaperBlur, shadow, edgeOpacity, lightColors })
  const visible = await extractVisible(input, layout)
  const image = await sharp(background).composite([
    { input: visible, left: layout.x, top: layout.y },
    { input: cover },
  ]).png().toBuffer()
  return { image, layout, crop: normalized }
}

async function writeVideoAssets(directory, {
  content,
  crop,
  canvas = VIDEO,
  theme = 'light',
  wallpaper = DEFAULT_WALLPAPER,
  radius = 12,
  chrome = true,
  bare = false,
  lights,
  wallpaperBlur,
  shadow,
  edgeOpacity,
  lightColors,
  fps,
} = {}) {
  if (!content) throw new Error('writeVideoAssets needs the logical content size')
  const normalized = normalizeCrop(crop, content)
  const layout = frameLayout(canvas, content, normalized, radius)
  const { background, cover } = await createLayers(layout, { theme, wallpaper, chrome, bare, lights, wallpaperBlur, shadow, edgeOpacity, lightColors })
  await fs.mkdir(directory, { recursive: true })
  const basePath = path.join(directory, 'video-base.png')
  const coverPath = path.join(directory, 'video-cover.png')
  await fs.writeFile(basePath, background)
  await fs.writeFile(coverPath, cover)
  return { layout, crop: normalized, basePath, coverPath, fps: fps ?? VIDEO.fps }
}

async function composePair(left, right, { background = '#111318', channels = 4 } = {}) {
  const [leftImage, rightImage] = [sharp(left), sharp(right)]
  const [leftMeta, rightMeta] = await Promise.all([leftImage.metadata(), rightImage.metadata()])
  const width = (leftMeta.width ?? 0) + (rightMeta.width ?? 0)
  const height = Math.max(leftMeta.height ?? 0, rightMeta.height ?? 0)
  if (!width || !height) throw new Error('Paired images have no dimensions')
  return sharp({
    create: { width, height, channels, background },
  }).composite([
    { input: left, left: 0, top: 0 },
    { input: right, left: leftMeta.width ?? 0, top: 0 },
  ]).png().toBuffer()
}

async function pairImages(beforePath, afterPath, outputPath, options = {}) {
  const image = await composePair(beforePath, afterPath, options)
  await fs.writeFile(outputPath, image)
}

module.exports = {
  AREA,
  DEFAULT_WALLPAPER,
  STILL,
  VIDEO,
  composePair,
  composeStill,
  createLayers,
  extractCrop,
  extractVisible,
  frameLayout,
  normalizeCrop,
  pairImages,
  sourceCropBox,
  wallpaperFor,
  writeVideoAssets,
}
