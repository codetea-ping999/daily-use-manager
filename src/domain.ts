export const CATEGORIES = ['洗濯・掃除', 'バス・スキンケア', 'キッチン', '衛生・ケア', 'その他'] as const
export type Category = (typeof CATEGORIES)[number]

export type Item = {
  id: string
  name: string
  category: Category
  unit: string
  quantity: number
  reorderAt: number
  dailyUse: number
  buyQuantity: number
  location: string
  barcode: string
  expiryDate: string // 最も近い期限（YYYY-MM-DD、任意）
  memo: string
  updatedAt: string
}

export type Movement = {
  id: string
  itemId: string
  kind: 'purchase' | 'consume' | 'adjust'
  quantity: number // 調整のみ増減差分を記録
  date: string // YYYY-MM-DD
  price?: number
  store?: string
  note?: string
  /** 在庫ゼロから買った日を周期の開始にする */
  cycleStart?: boolean
  /** 実際に使い切った日（消費量ではなく周期の終了） */
  runout?: boolean
}

export type AppData = {
  version: 2
  items: Item[]
  movements: Movement[]
  checked: string[]
  planned: string[]
}

export const STORAGE_KEY = 'daily-use-manager:v2'
export const LEGACY_STORAGE_KEY = 'daily-use-manager:v1'
export const emptyData = (): AppData => ({ version: 2, items: [], movements: [], checked: [], planned: [] })
export const todayISO = () => new Date().toLocaleDateString('sv-SE')
const formatDecimal = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 })
// 0.1 未満の値を小数 2 桁に丸めると 0.004 が「0」になるため、有効数字 3 桁で表示する
const formatSmall = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 3 })
export const formatNumber = (number: number) => (number !== 0 && Math.abs(number) < 0.1 ? formatSmall : formatDecimal).format(number)
export const formatYen = (number: number) => new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 }).format(number)
export const isProductBarcode = (value: string) => /^(?:\d{8}|\d{12,14})$/.test(value)

export function createMovement(item: Item, kind: Movement['kind'], amount: number, date: string, id: string, price?: number, store?: string): Movement {
  const movement: Movement = {
    id, itemId: item.id, kind, quantity: kind === 'adjust' ? amount - item.quantity : amount, date,
    ...(kind === 'purchase' && item.quantity === 0 ? { cycleStart: true } : {}),
    ...(kind === 'consume' && item.quantity > 0 && amount === item.quantity ? { runout: true } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(store?.trim() ? { store: store.trim() } : {}),
  }
  return movement
}

export type ConsumptionCycle = { startDate: string; endDate: string; quantity: number; days: number }

/**
 * 在庫ゼロから始まった購入→使い切りを完成した周期とみなす。
 * 途中で追加購入した量は含める。棚卸し調整が挟まる周期は推定から除外する。
 * 同日操作は保存配列が「新しいイベントほど先頭」であることを前提に並べ直す。
 */
export function completedCycles(itemId: string, movements: Movement[], today = todayISO()): ConsumptionCycle[] {
  const ordered = movements.map((movement, index) => ({ movement, index }))
    .filter(({ movement }) => movement.itemId === itemId && movement.date <= today)
    .sort((a, b) => a.movement.date.localeCompare(b.movement.date) || b.index - a.index)
  const completed: ConsumptionCycle[] = []
  let active: { startDate: string; quantity: number; invalid: boolean } | null = null
  for (const { movement } of ordered) {
    if (movement.kind === 'purchase') {
      if (movement.cycleStart) active = { startDate: movement.date, quantity: movement.quantity, invalid: false }
      else if (active) active.quantity += movement.quantity
    } else if (movement.kind === 'adjust' && active) {
      active.invalid = true
    } else if (movement.kind === 'consume' && movement.runout) {
      if (active && !active.invalid && active.quantity > 0) {
        const days = Math.round((Date.parse(`${movement.date}T00:00:00Z`) - Date.parse(`${active.startDate}T00:00:00Z`)) / 86400000) + 1
        if (days > 0) completed.push({ startDate: active.startDate, endDate: movement.date, quantity: active.quantity, days })
      }
      active = null
    }
  }
  return completed
}

export function cycleStats(itemId: string, movements: Movement[], today = todayISO()) {
  const cycles = completedCycles(itemId, movements, today).slice(-3)
  if (!cycles.length) return null
  const totalDays = cycles.reduce((sum, cycle) => sum + cycle.days, 0)
  const totalQuantity = cycles.reduce((sum, cycle) => sum + cycle.quantity, 0)
  return { count: cycles.length, averageDays: totalDays / cycles.length, dailyRate: totalQuantity / totalDays, lastRunout: cycles[cycles.length - 1].endDate }
}

export function usageRate(item: Item, movements: Movement[], today = todayISO()) {
  const learned = cycleStats(item.id, movements, today)
  if (learned) return { rate: learned.dailyRate, source: '使い切り実績' as const }
  const date = new Date(`${today}T00:00:00`)
  const history = movements.filter((m) => {
    const elapsed = Math.round((date.getTime() - new Date(`${m.date}T00:00:00`).getTime()) / 86400000)
    return m.itemId === item.id && m.kind === 'consume' && !m.runout && elapsed >= 0 && elapsed < 30
  })
  const first = history.reduce((earliest, m) => m.date < earliest ? m.date : earliest, today)
  const span = Math.round((date.getTime() - new Date(`${first}T00:00:00`).getTime()) / 86400000) + 1
  if (history.length >= 2 && span >= 7) {
    return { rate: history.reduce((sum, m) => sum + m.quantity, 0) / span, source: '実績' as const }
  }
  return { rate: item.dailyUse, source: item.dailyUse > 0 ? '目安' as const : '未設定' as const }
}

export function itemForecast(item: Item, movements: Movement[], today = todayISO()) {
  const { rate, source } = usageRate(item, movements, today)
  const daysLeft = rate > 0 ? Math.max(0, Math.floor(item.quantity / rate)) : null
  const daysToReorder = rate > 0 ? Math.max(0, Math.floor((item.quantity - item.reorderAt) / rate)) : null
  const urgent = item.quantity <= item.reorderAt || (daysToReorder !== null && daysToReorder <= 7)
  return { rate, source, daysLeft, daysToReorder, urgent, empty: item.quantity <= 0 }
}

export function recordMovement(item: Item, kind: Movement['kind'], amount: number): Item {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('数量は0以上の数値で入力してください')
  const quantity = kind === 'purchase' ? item.quantity + amount : kind === 'consume' ? item.quantity - amount : amount
  if (quantity < 0) throw new Error('在庫数を超えて使用できません')
  // 浮動小数点の誤差だけを除き、入力された小数精度は保つ（小さな数量が丸めで消えないように）
  return { ...item, quantity: Math.round(quantity * 1e9) / 1e9, updatedAt: todayISO() }
}

export function expiryStatus(item: Item, today = todayISO()) {
  if (!item.expiryDate) return { days: null, status: 'none' as const }
  const days = Math.round((Date.parse(`${item.expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
  return { days, status: days < 0 ? 'expired' as const : days <= 30 ? 'soon' as const : 'ok' as const }
}

export function purchasePrice(itemId: string, movements: Movement[]) {
  const priced = movements.filter((m) => m.itemId === itemId && m.kind === 'purchase' && m.price !== undefined && m.quantity > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
  if (!priced.length) return null
  const latest = priced[0]
  const cheapest = priced.reduce((a, b) => (a.price! / a.quantity) <= (b.price! / b.quantity) ? a : b)
  return {
    last: { price: latest.price!, quantity: latest.quantity, unitPrice: latest.price! / latest.quantity, date: latest.date, store: latest.store || '' },
    best: { unitPrice: cheapest.price! / cheapest.quantity, date: cheapest.date, store: cheapest.store || '' },
  }
}

export function applyStocktake(data: AppData, updates: Record<string, number>, date = todayISO(), idFactory: () => string = () => crypto.randomUUID()) {
  const changes = data.items.filter((item) => Object.prototype.hasOwnProperty.call(updates, item.id) && updates[item.id] !== item.quantity)
  if (changes.some((item) => !Number.isFinite(updates[item.id]) || updates[item.id] < 0)) throw new Error('棚卸し数量は0以上で入力してください')
  if (!changes.length) return { data, changed: 0 }
  const movements: Movement[] = changes.map((item) => ({
    id: idFactory(), itemId: item.id, kind: 'adjust', quantity: updates[item.id] - item.quantity,
    date, note: '棚卸しによる調整',
  }))
  return {
    data: {
      ...data,
      items: data.items.map((item) => Object.prototype.hasOwnProperty.call(updates, item.id) ? { ...item, quantity: updates[item.id], updatedAt: date } : item),
      movements: [...movements, ...data.movements],
    },
    changed: changes.length,
  }
}

function isValidShape(value: unknown, version: 1 | 2): boolean {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  if (data.version !== version || !Array.isArray(data.items) || !Array.isArray(data.movements) || !Array.isArray(data.checked) || !Array.isArray(data.planned)) return false
  const finitePositive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
  const string = (s: unknown) => typeof s === 'string'
  const dateOrEmpty = (s: unknown) => s === '' || (string(s) && /^\d{4}-\d{2}-\d{2}$/.test(s as string) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)))
  const itemsValid = data.items.every((i: unknown) => {
    if (!i || typeof i !== 'object') return false
    const x = i as Record<string, unknown>
    return string(x.id) && string(x.name) && x.name !== '' && CATEGORIES.includes(x.category as Category) &&
      string(x.unit) && string(x.memo) && string(x.updatedAt) &&
      finitePositive(x.quantity) && finitePositive(x.reorderAt) && finitePositive(x.dailyUse) && finitePositive(x.buyQuantity) &&
      (version === 1 || (string(x.location) && string(x.barcode) && dateOrEmpty(x.expiryDate)))
  })
  const movementsValid = data.movements.every((m: unknown) => {
    if (!m || typeof m !== 'object') return false
    const x = m as Record<string, unknown>
    return string(x.id) && string(x.itemId) && ['purchase', 'consume', 'adjust'].includes(x.kind as string) &&
      typeof x.quantity === 'number' && Number.isFinite(x.quantity) && string(x.date) && /^\d{4}-\d{2}-\d{2}$/.test(x.date as string) &&
      (x.kind === 'adjust' || x.quantity >= 0) && (x.price === undefined || finitePositive(x.price)) && (x.store === undefined || string(x.store)) && (x.note === undefined || string(x.note)) &&
      (x.cycleStart === undefined || (x.kind === 'purchase' && x.cycleStart === true)) &&
      (x.runout === undefined || (x.kind === 'consume' && x.runout === true))
  })
  return itemsValid && movementsValid && data.checked.every(string) && data.planned.every(string) &&
    new Set((data.items as Item[]).map((i) => i.id)).size === data.items.length
}

export function isValidData(value: unknown): value is AppData { return isValidShape(value, 2) }

/** v1ブラウザ保存・JSONバックアップを破棄せずv2形式に揃える */
export function migrateData(value: unknown): AppData | null {
  if (isValidData(value)) return value
  if (!isValidShape(value, 1)) return null
  const legacy = value as Omit<AppData, 'version' | 'items'> & {
    version: 1
    items: Omit<Item, 'location' | 'barcode' | 'expiryDate'>[]
  }
  return {
    ...legacy, version: 2,
    items: legacy.items.map((i) => ({ ...i, location: '', barcode: '', expiryDate: '' })),
  }
}

export function demoData(): AppData {
  const date = todayISO()
  const daysAgo = (days: number) => {
    const d = new Date(`${date}T00:00:00`)
    d.setDate(d.getDate() - days)
    return d.toLocaleDateString('sv-SE')
  }
  return {
    version: 2,
    checked: [],
    planned: [],
    items: [
      { id: 'demo-1', name: '液体洗濯洗剤', category: '洗濯・掃除', unit: 'mL', quantity: 420, reorderAt: 250, dailyUse: 35, buyQuantity: 900, location: '洗面所', barcode: '', expiryDate: '', memo: '詰め替え用', updatedAt: date },
      { id: 'demo-2', name: 'ボディソープ', category: 'バス・スキンケア', unit: 'mL', quantity: 180, reorderAt: 120, dailyUse: 12, buyQuantity: 450, location: '浴室', barcode: '', expiryDate: '', memo: '', updatedAt: date },
      { id: 'demo-3', name: 'キッチンペーパー', category: 'キッチン', unit: 'ロール', quantity: 3, reorderAt: 1, dailyUse: 0.08, buyQuantity: 4, location: 'キッチン', barcode: '', expiryDate: '', memo: '', updatedAt: date },
      { id: 'demo-4', name: '歯みがき粉', category: '衛生・ケア', unit: 'g', quantity: 75, reorderAt: 30, dailyUse: 2, buyQuantity: 120, location: '洗面所', barcode: '', expiryDate: '', memo: '', updatedAt: date },
      { id: 'demo-5', name: '浴室用洗剤', category: '洗濯・掃除', unit: 'mL', quantity: 50, reorderAt: 80, dailyUse: 8, buyQuantity: 500, location: '浴室', barcode: '', expiryDate: '', memo: '', updatedAt: date },
    ],
    movements: [
      { id: 'demo-log-1', itemId: 'demo-1', kind: 'consume', quantity: 140, date: daysAgo(12) },
      { id: 'demo-log-2', itemId: 'demo-1', kind: 'consume', quantity: 120, date: daysAgo(2) },
      { id: 'demo-log-3', itemId: 'demo-2', kind: 'purchase', quantity: 450, date: daysAgo(15), price: 498, store: 'サンプル店' },
      { id: 'demo-log-4', itemId: 'demo-5', kind: 'consume', quantity: 60, date: daysAgo(4) },
    ],
  }
}
