// CommonJS版 eapi 加密，参考 src/renderer/utils/musicSdk/wy/utils/crypto.js
import { createCipheriv, createHash } from 'node:crypto'

const eapiKey = 'e82ckenh8dichen8'

const aesEncrypt = (buffer: Buffer, mode: string, key: Buffer, iv: Buffer | null = null) => {
  const cipher = createCipheriv(mode, key, iv)
  return Buffer.concat([cipher.update(buffer), cipher.final()])
}

export const eapi = (url: string, object: unknown) => {
  const text = typeof object === 'object' ? JSON.stringify(object) : object
  const message = `nobody${url}use${text}md5forencrypt`
  const digest = createHash('md5').update(message).digest('hex')
  const data = `${url}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
  return {
    params: aesEncrypt(Buffer.from(data), 'aes-128-ecb', Buffer.from(eapiKey), null).toString('hex').toUpperCase(),
  }
}
