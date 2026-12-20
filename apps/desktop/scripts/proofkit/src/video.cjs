/** Video encoding primitives for framed proof captures. */
const { execFile, execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs/promises')
const path = require('node:path')
const sharp = require('sharp')
const { VIDEO, createLayers } = require('./frame.cjs')

const execFileAsync = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, (error, stdout, stderr) => error ? reject(Object.assign(error, { stderr })) : resolve({ stdout, stderr }))
})

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => code === 0
      ? resolve()
      : reject(new Error(`${command} exited ${code}: ${stderr.trim()}`)))
  })
}

function ffmpegBinary() {
  if (process.env.FFMPEG) return process.env.FFMPEG
  for (const candidate of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
    try { execFileSync(candidate, ['-version'], { stdio: 'ignore' }); return candidate } catch {}
  }
  try {
    const bundled = require('ffmpeg-static')
    if (bundled) return bundled
  } catch {}
  return 'ffmpeg'
}

/** Encodes a sequence of already cropped encoded frames into the framed presentation video. */
async function encodeFramedVideo({
  input,
  output,
  basePath,
  coverPath,
  layout,
  fps = VIDEO.fps,
  duration,
  ffmpeg = ffmpegBinary(),
  preset = 'medium',
  crf = 21,
}) {
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-loop', '1', '-framerate', String(fps), '-i', basePath,
    '-loop', '1', '-framerate', String(fps), '-i', coverPath,
    '-framerate', String(fps), '-i', input,
    '-filter_complex', `[2:v]scale=${layout.width}:${layout.height}:flags=lanczos,format=rgba[content];[0:v][content]overlay=${layout.x}:${layout.y}[framed];[framed][1:v]overlay=0:0,scale=iw:ih:in_range=auto:out_range=limited,format=yuv420p[out]`,
    '-map', '[out]', '-t', String(duration), '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', output,
  ]
  await execFileAsync(ffmpeg, args)
}

/**
 * Writes raw window bitmaps at a constant rate while capturing, then composites and encodes.
 * The adapter owns turning its native frame representation into a BGRA bitmap; this recorder
 * owns lossless intermediate encoding and final macOS-frame compositing.
 */
function createRawVideoRecorder({
  layout,
  directory,
  fps = VIDEO.fps,
  outputFps = fps,
  bare = false,
  ffmpeg = ffmpegBinary(),
}) {
  if (!layout?.visible?.width || !layout?.visible?.height) throw new Error('createRawVideoRecorder needs a frame layout')
  const raw = path.join(directory, `raw-${process.pid}-${Date.now()}.mkv`)
  const codec = bare
    ? ['-c:v', 'ffv1', '-pix_fmt', 'bgra']
    : ['-c:v', 'libx264rgb', '-preset', 'ultrafast', '-qp', '0']
  const child = spawn(
    ffmpeg,
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'bgra',
      '-s',
      `${layout.visible.width}x${layout.visible.height}`,
      '-r',
      String(fps),
      '-i',
      '-',
      ...codec,
      raw,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  )
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += chunk })
  const closed = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', code => code === 0
      ? resolve()
      : reject(new Error(`ffmpeg exited ${code}: ${stderr.trim()}`)))
  })

  return {
    rawPath: raw,
    async write(bitmap) {
      if (!child.stdin.write(bitmap)) {
        await new Promise(resolve => child.stdin.once('drain', resolve))
      }
    },
    async finish(output, options = {}) {
      child.stdin.end()
      await closed
      const { background, cover } = await createLayers(layout, { ...options, bare })
      const backgroundPath = path.join(directory, 'background.png')
      const coverPath = path.join(directory, 'cover.png')
      await sharp(background).toFile(backgroundPath)
      await sharp(cover).toFile(coverPath)
      await run(ffmpeg, [
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        String(fps),
        '-loop',
        '1',
        '-i',
        backgroundPath,
        '-i',
        raw,
        '-framerate',
        String(fps),
        '-loop',
        '1',
        '-i',
        coverPath,
        '-filter_complex',
        `[1:v]setpts=N/${fps}/TB[w];[0:v][w]overlay=${layout.visible.x}:${layout.visible.y}:shortest=1[a];[a][2:v]overlay=0:0:shortest=1,fps=${outputFps}[v]`,
        '-map',
        '[v]',
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        options.preset ?? 'veryslow',
        '-crf',
        String(options.crf ?? 26),
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        output,
      ])
    },
  }
}

module.exports = {
  createRawVideoRecorder,
  encodeFramedVideo,
  ffmpegBinary,
  run,
}
