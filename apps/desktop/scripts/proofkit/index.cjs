const frame = require('./src/frame.cjs')
const video = require('./src/video.cjs')
const contract = require('./src/contract.cjs')

module.exports = {
  ...frame,
  ...video,
  ...contract,
}
