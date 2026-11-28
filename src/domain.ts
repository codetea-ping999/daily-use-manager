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
export const formatNumber = (number: number) => new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 }).format(number)
export const formatYen = (number: number) => new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 }).format(number)

export function usageRate(item: Item, movements: Movement[], today = todayISO()) {
  const date = new Date(`${today}T00:00:00`)
  const history = movements.filter((m) => {
    const elapsed = Math.round((date.getTime() - new Date(`${m.date}T00:00:00`).getTime()) / 86400000)
    return m.itemId === item.id && m.kind === 'consume' && elapsed >= 0 && elapsed < 30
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
  return { ...item, quantity: Math.round(quantity * 1000) / 1000, updatedAt: todayISO() }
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
      (x.kind === 'adjust' || x.quantity >= 0) && (x.price === undefined || finitePositive(x.price)) && (x.store === undefined || string(x.store)) && (x.note === undefined || string(x.note))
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
