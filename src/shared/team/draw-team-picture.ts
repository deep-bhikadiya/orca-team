// Orca Team: a chosen picture as the small JPEG that a team server keeps. DOM only: the desktop's renderer
// and the phone's page draw it on a canvas.
import { base64DecodedByteLength } from '../agent-session/agent-session-attachments'
import { MAX_TEAM_PICTURE_BYTES, TEAM_PICTURE_SIZE } from './team-pictures'

const QUALITIES = [0.9, 0.8, 0.6, 0.4]

/** `square` as base64 JPEG. A busy picture gets a lower quality until it is small enough. */
export function teamPictureJpeg(square: CanvasImageSource): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TEAM_PICTURE_SIZE
  try {
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('team_picture_no_canvas')
    }
    // A JPEG has no see-through parts; they would turn black.
    context.fillStyle = 'white'
    context.fillRect(0, 0, TEAM_PICTURE_SIZE, TEAM_PICTURE_SIZE)
    context.imageSmoothingQuality = 'high'
    context.drawImage(square, 0, 0, TEAM_PICTURE_SIZE, TEAM_PICTURE_SIZE)
    for (const quality of QUALITIES) {
      const jpeg = canvas.toDataURL('image/jpeg', quality).replace(/^data:image\/jpeg;base64,/, '')
      if (base64DecodedByteLength(jpeg) <= MAX_TEAM_PICTURE_BYTES) {
        return jpeg
      }
    }
    throw new Error('team_picture_too_large')
  } finally {
    canvas.width = canvas.height = 0
  }
}
