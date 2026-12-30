import { appInfo, platform } from 'nsh'
import { nativeReleaseOrigin } from './online'
import { ApiError } from './api'
import { backupLimitMiB, chunkSize as size, maxBackupParts, digest, validateSnapshot, type SnapshotV2 } from './snapshot'

export type Meta = { id:string; createdAt:string; digest:string; parts:number }
const origin = platform.os === 'web' ? '' : appInfo().development ? 'http://127.0.0.1:8787' : nativeReleaseOrigin

async function request(token:string, path:string, body?:ArrayBuffer|Record<string,unknown>) {
  const binary = body instanceof ArrayBuffer
  const headers = new Headers({ Authorization:'Bearer ' + token })
  if (body) headers.set('Content-Type', binary ? 'application/octet-stream' : 'application/json')
  const response = await fetch(origin + '/api/snapshots' + path, {
    method:binary ? 'PUT' : body ? 'POST' : 'GET', headers,
    body:binary ? body : JSON.stringify(body), signal:AbortSignal.timeout(60000),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(response.status, data?.error || '云备份传输失败。')
  }
  return response
}

export async function listSnapshots(token:string):Promise<Meta[]> {
  return (await request(token, '')).json()
}

export async function uploadSnapshot(token:string, s:SnapshotV2, expectedId:string|null):Promise<Meta> {
  const bytes = new TextEncoder().encode(JSON.stringify(validateSnapshot(s, s.familyId)))
  const parts = Math.ceil(bytes.length / size)
  if (parts > maxBackupParts) throw new Error(`账本和照片编码后超过 ${backupLimitMiB} MiB，未上传。`)
  const checksum = await digest(bytes)
  const { id } = await (await request(token, '/start', { expectedId, parts, digest:checksum })).json()
  for (let i = 0; i < parts; i++) {
    await request(token, '/'+id+'/parts/'+i, bytes.slice(i*size, (i+1)*size).buffer)
  }
  const meta = await (await request(token, '/'+id+'/finish', {})).json()
  if (meta.id !== id || meta.digest !== checksum || meta.parts !== parts) throw new Error('备份校验失败。')
  return meta
}

export async function downloadSnapshot(token:string, source:{id:string}|{legacy:true}):Promise<SnapshotV2> {
  const meta:Meta|undefined = 'legacy' in source ? await (await request(token, '/legacy')).json()
    : (await listSnapshots(token)).find(item => item.id === source.id)
  if (!meta) throw new ApiError(404, '备份已过期，请刷新列表。')
  const bytes = new Uint8Array(meta.parts * size)
  let length = 0
  for (let i = 0; i < meta.parts; i++) {
    const response = await request(token, '/'+meta.id+'/parts/'+i)
    const chunk = new Uint8Array(await response.arrayBuffer())
    if (!chunk.length || chunk.length > size || (i < meta.parts-1 && chunk.length !== size)) throw new Error('备份分块损坏。')
    bytes.set(chunk, length)
    length += chunk.length
  }
  const data = bytes.subarray(0, length)
  if (await digest(data) !== meta.digest) throw new Error('备份校验失败。')
  const snapshot = JSON.parse(new TextDecoder().decode(data))
  return validateSnapshot(snapshot, snapshot.familyId)
}
