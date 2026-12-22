/**
 * HTTP 请求模块 - 基于原项目的 request.js
 * 自动处理 JSON 解析与字符编码（UTF-8 优先，失败回退 GBK），与原项目行为一致
 */

import needle from 'needle'
import iconv from 'iconv-lite'
import type { ClientRequest } from 'node:http'

type Options = needle.NeedleOptions & {
  method?: needle.NeedleHttpVerbs
  body?: needle.BodyData
  form?: needle.BodyData
  formData?: needle.BodyData
}

interface HttpTask {
  isCancelled: boolean
  requestObj: ClientRequest | null
  cancelFn: ((error: Error) => void) | null
  cancelHttp: () => void
}

const defaultHeaders = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/69.0.3497.100 Safari/537.36',
}

/**
 * 将响应原始字节解码为字符串。
 * 优先 UTF-8；若出现 U+FFFD 替换符（说明不是合法 UTF-8，可能是 GBK），回退尝试 GBK。
 * 避免把 GBK 字节强行按 UTF-8 解码而烧成不可恢复的替换符。
 */
function decodeBody(raw: Buffer) {
  const utf8 = iconv.decode(raw, 'utf8')
  if (utf8.indexOf('�') === -1) return utf8
  const gbk = iconv.decode(raw, 'gbk')
  if (gbk.indexOf('�') === -1) return gbk
  return utf8
}

/**
 * 底层请求函数 - 模仿原项目的 request 函数
 * 关键：自动将响应字符串解析为 JSON
 */
const request = (url: string, options: Options, callback: needle.NeedleCallback) => {
  let data: needle.BodyData | undefined
  if (options.body) {
    data = options.body
  } else if (options.form) {
    data = options.form
    options.json = false
  } else if (options.formData) {
    data = options.formData
    options.json = false
  }
  options.response_timeout = options.timeout

  return (needle.request(options.method || 'get', url, data as needle.BodyData, options, (err, resp) => {
    if (!err) {
      // 解码（UTF-8 优先，回退 GBK），再尝试解析 JSON
      const body = decodeBody(resp.raw)
      resp.body = body
      try {
        resp.body = JSON.parse(resp.body)
      } catch {
        // 忽略 JSON 解析错误
      }
    }
    callback(err, resp, err ? null : resp.body)
  }) as NodeJS.ReadableStream & { request: ClientRequest }).request
}

/**
 * 构建 Promise 形式的请求
 */
const buildHttpPromise = (url: string, options: Options) => {
  const obj: HttpTask = {
    isCancelled: false,
    requestObj: null,
    cancelFn: null,
    cancelHttp: () => {
      if (!obj.requestObj) return obj.isCancelled = true
      if (obj.requestObj && obj.requestObj.abort) {
        obj.requestObj.abort()
      }
      obj.requestObj = null
      if (obj.cancelFn) {
        obj.cancelFn(new Error('请求已取消'))
        obj.cancelFn = null
      }
    },
  }

  const promise = new Promise<needle.NeedleResponse>((resolve, reject) => {
    obj.cancelFn = reject

    const requestObj = request(url, {
      ...options,
      headers: Object.assign({}, defaultHeaders, options.headers || {}),
      timeout: options.timeout || 5000,
    }, (err, resp) => {
      obj.requestObj = null
      obj.cancelFn = null
      if (err) return reject(err)
      resolve(resp)
    })

    obj.requestObj = requestObj
    if (obj.isCancelled) obj.cancelHttp()
  })

  return Object.assign(obj, { promise })
}

/**
 * HTTP Fetch - Promise 形式的请求（与原项目 httpFetch 行为一致）
 * @param {string} url - 请求地址
 * @param {object} options - 选项
 * @returns {{ promise: Promise<{ statusCode: number, body: unknown }>, cancelHttp: () => void }}
 */
const httpFetch = (url: string, options: Options = { method: 'get' }): HttpTask & { promise: Promise<needle.NeedleResponse> } => {
  const requestObj = buildHttpPromise(url, options)

  // 添加错误处理
  requestObj.promise = requestObj.promise.catch((err: NodeJS.ErrnoException) => {
    if (err.message === 'socket hang up') {
      return Promise.reject(new Error('服务器无法访问'))
    }
    switch (err.code) {
      case 'ETIMEDOUT':
      case 'ESOCKETTIMEDOUT':
        return Promise.reject(new Error('请求超时'))
      case 'ENOTFOUND':
        return Promise.reject(new Error('网络未连接'))
      default:
        return Promise.reject(err)
    }
  })

  return requestObj
}

/**
 * 简化的 httpFetch 包装 - 只返回 body
 * 使搜索模块代码更简洁
 */
const simpleFetch = async (url: string, options: Options = {}): Promise<unknown> => {
  const requestObj = httpFetch(url, options)
  const resp = await requestObj.promise
  return resp.body
}

// 保持 Node require 和 Webpack 默认导入拿到同一个请求对象。
export = { request, httpFetch, simpleFetch }
