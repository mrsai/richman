import {localRequest,storeImage,loadImage} from './localRequest'
import type { ExamState } from './exam'
import { appInfo, platform, Storage } from 'nsh'
import { demoRequest, isDemoSession } from './demo'
import { nativeReleaseOrigin } from './online'

const nativeRelease = platform.os !== 'web' && !appInfo().development
const apiOrigin = platform.os === 'web' ? '' : nativeRelease ? nativeReleaseOrigin : 'http://127.0.0.1:8787'

function serviceUrl(path: string) {
  if (nativeRelease && !/^https:\/\/[a-z0-9.-]+\.[a-z]+$/.test(apiOrigin)) {
    throw new Error('此安装包尚未配置线上服务地址。')
  }
  return apiOrigin + path
}

// Web storage is already origin-scoped. Native builds can share one app sandbox.
const prefix = nativeRelease ? apiOrigin + ':' : ''
const sessionKey = prefix + 'richman-nsh-parent-session'
const roleKey = prefix + 'richman-nsh-session-role'
const childProfilesKey = prefix + 'richman-child-profiles'
const localFamiliesKey = prefix + 'richman-local-families'
const familyProfileKey = prefix + 'richman-family-profile'
const browser = globalThis as typeof globalThis & {
  sessionStorage?: {
    getItem(key: string): string | null
    setItem(key: string, value: string): void
    removeItem(key: string): void
  }
}

export function readTabSession() {
  try { return browser.sessionStorage?.getItem(sessionKey) ?? '' } catch { return '' }
}

export function saveTabSession(token: string) {
  try {
    if (token) browser.sessionStorage?.setItem(sessionKey, token)
    else browser.sessionStorage?.removeItem(sessionKey)
  } catch {}
}

export function readTabRole(): 'parent' | 'child' {
  try { return browser.sessionStorage?.getItem(roleKey) === 'child' ? 'child' : 'parent' } catch { return 'parent' }
}

export function saveTabRole(role: 'parent' | 'child' | '') {
  try {
    if (role) browser.sessionStorage?.setItem(roleKey, role)
    else browser.sessionStorage?.removeItem(roleKey)
  } catch {}
}

export type ChildProfile = { id: string; displayName: string; avatarKey?: string | null }

export async function readChildProfiles(): Promise<ChildProfile[]> {
  try {
    const stored = JSON.parse(await Storage.getItem(childProfilesKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter(profile => typeof profile?.id === 'string' && typeof profile?.displayName === 'string') : []
  } catch { return [] }
}

export async function saveChildProfiles(profiles: ChildProfile[]) {
  try { await Storage.setItem(childProfilesKey, JSON.stringify(profiles)) } catch {}
}

export interface Dashboard {
  family: { parentDisplayName: string; lastInterestDate: string; timezone: string; defaultAnnualRatePpm?: number; parentAvatarKey?: string | null }
  children: {
    id: string
    displayName: string
    avatarKey?: string | null
    annualRatePpm?: number | null
    nextAnnualRatePpm?: number
    remainder?: number
    balanceCents: number | null
    availableCents: number | null
    principalCents: number | null
    earningsCents: number | null
    heldCents: number | null
    spentCents: number | null
  }[]
  inbox: {
    id: string
    childId: string
    kind: 'task' | 'withdrawal' | 'deposit' | 'job'
    description: string
    amountCents: number | null
    queuedAt: string
  }[]
}

export interface ChildAccount {
  id: string
  displayName: string
  avatarKey: string | null
  principalCents: number
  earningsCents: number
  heldCents: number
  spentCents: number
  annualRatePpm: number
  nextAnnualRatePpm?: number
  remainder?: number
  balanceCents: number
  availableCents: number
}

export interface ChildTask {
  id: string
  title: string
  rewardCents: number
  status: 'pending' | 'submitted' | 'completed' | 'withdrawn'
  rejectReason: string | null
  category?: string
  origin?: 'parent' | 'child'
}

export interface Forecast {
  targetDate: string
  annualRatePpm: number
  nextAnnualRatePpm: number | null
  principalCents: number
  earningsCents: number
  balanceCents: number
  assumptions: string
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export type ApiOptions = {
  method?: 'GET' | 'POST'
  body?: Record<string, string | number | number[]>
  token?: string
  key?: string
}

export async function api<T>(path:string, options:ApiOptions = {}): Promise<T> {
  if (isDemoSession(options.token)) return await demoRequest(path, options) as T
  const { method = 'GET', body, token, key } = options
  const privacyRequest=method==='POST'&&path==='/api/privacy/requests'&&token&&!token.startsWith('local:')
  const online = privacyRequest || !token && (method==='GET' && path==='/api/privacy' ||
    method==='POST' && ['/api/auth/login','/api/auth/signup/family','/api/auth/signup/request',
      '/api/auth/signup/verify','/api/auth/recover/request','/api/auth/recover/verify'].includes(path))
  if (!online) return localRequest<T>(path,options)
  const headers = new Headers({ Accept: 'application/json' })
  if (body) headers.set('Content-Type', 'application/json')
  if (key) headers.set('Idempotency-Key', key)
  const url = serviceUrl(path)
  let response: Response
  try {
    response = await fetch(url, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error('暂时无法连接服务，请重试。')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new ApiError(response.status, data?.error || '服务暂时无法处理请求，请重试。')
  }
  return data as T
}

export type LedgerEntry = {
  id: string; childId: string; kind: string; title: string; date: string
  principal: number; earnings: number; spent: number; image?: string | null; imageKind?: Wish['imageKind'] | null; category?: string
}
export type Wish = {
  id: string; childId: string; title: string; targetCents: number
  image: string; imageKind?: 'uploaded' | 'builtin'; status: 'active' | 'redeemed'; pending: string | null
}
export type RequestItem = {
  id: string; childId: string; kind: 'deposit' | 'withdrawal' | 'job'
  title: string; amountCents: number; status: string; createdAt: string; rejectReason?: string
  image?: string | null; imageKind?: Wish['imageKind'] | null
}
export type Template = { id: string; title: string; rewardCents: number; category: string }
export interface Book {
  today: string
  photoUploadEnabled?: boolean
  ledger: LedgerEntry[]
  goals: Wish[]
  tasks: (ChildTask & { childId: string })[]
  requests: RequestItem[]
  templates: Template[]
  progress: { item: string; status: string }[]
}

export type FamilyProfile = { displayName: string; email: string; avatarKey?: string | null; unlock?: string }
export type LocalFamily = { parent: FamilyProfile; children: ChildProfile[] }

export async function readLocalFamilies(): Promise<LocalFamily[]> {
  try {
    const families: unknown = JSON.parse(await Storage.getItem(localFamiliesKey) ?? '[]')
    return Array.isArray(families) ? families.filter(item=>typeof item?.parent?.email==='string'&&Array.isArray(item.children)) : []
  } catch { return [] }
}
export async function saveLocalFamilies(families: LocalFamily[]) {
  try { await Storage.setItem(localFamiliesKey, JSON.stringify(families)) } catch {}
}

export async function readFamilyProfile(): Promise<FamilyProfile | null> {
  try {
    return JSON.parse(await Storage.getItem(familyProfileKey) ?? 'null')
  } catch { return null }
}

export async function saveFamilyProfile(profile: FamilyProfile | null) {
  try { await Storage.setItem(familyProfileKey, JSON.stringify(profile)) } catch {}
}

export async function uploadWishImage(file: File, token: string) {
  if (isDemoSession(token)) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return await demoRequest('/api/demo/image', { token, method: 'POST', body: { image: 'data:' + file.type + ';base64,' + btoa(binary) } }) as string
  }
  return storeImage(file,token)
}

export async function readWishImage(id: string, token: string) {
  if (isDemoSession(token)) return await demoRequest('/api/demo/image/' + id, { token }) as string
  return loadImage(id,token)
}

export const loadExam = (token:string) => api<ExamState>('/api/exam',{token})
export const submitExam = (token:string,key:string,answers:number[]) =>
  api<{score:number,exam:ExamState}>('/api/exam/submit',{method:'POST',token,key,body:{answers}})
export const claimExam = (token:string,key:string) =>
  api<ExamState>('/api/exam/claim',{method:'POST',token,key,body:{}})
