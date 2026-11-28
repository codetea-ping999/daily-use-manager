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
  version: 1
  items: Item[]
  movements: Movement[]
  checked: string[]
  planned: string[]
}

export const STORAGE_KEY = 'daily-use-manager:v1'
export const emptyData = (): AppData => ({ version: 1, items: [], movements: [], checked: [], planned: [] })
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

export function isValidData(value: unknown): value is AppData {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  if (data.version !== 1 || !Array.isArray(data.items) || !Array.isArray(data.movements) || !Array.isArray(data.checked) || !Array.isArray(data.planned)) return false
  const finitePositive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
  const string = (s: unknown) => typeof s === 'string'
  const itemsValid = data.items.every((i: unknown) => {
    if (!i || typeof i !== 'object') return false
    const x = i as Record<string, unknown>
    return string(x.id) && string(x.name) && x.name !== '' && CATEGORIES.includes(x.category as Category) &&
      string(x.unit) && string(x.memo) && string(x.updatedAt) &&
      finitePositive(x.quantity) && finitePositive(x.reorderAt) && finitePositive(x.dailyUse) && finitePositive(x.buyQuantity)
  })
  const movementsValid = data.movements.every((m: unknown) => {
    if (!m || typeof m !== 'object') return false
    const x = m as Record<string, unknown>
    return string(x.id) && string(x.itemId) && ['purchase', 'consume', 'adjust'].includes(x.kind as string) &&
      typeof x.quantity === 'number' && Number.isFinite(x.quantity) && string(x.date) && /^\d{4}-\d{2}-\d{2}$/.test(x.date as string) &&
      (x.price === undefined || finitePositive(x.price)) && (x.store === undefined || string(x.store)) && (x.note === undefined || string(x.note))
  })
  return itemsValid && movementsValid && data.checked.every(string) && data.planned.every(string) &&
    new Set((data.items as Item[]).map((i) => i.id)).size === data.items.length
}

export function demoData(): AppData {
  const date = todayISO()
  const daysAgo = (days: number) => {
    const d = new Date(`${date}T00:00:00`)
    d.setDate(d.getDate() - days)
    return d.toLocaleDateString('sv-SE')
  }
  return {
    version: 1,
    checked: [],
    planned: [],
    items: [
      { id: 'demo-1', name: '液体洗濯洗剤', category: '洗濯・掃除', unit: 'mL', quantity: 420, reorderAt: 250, dailyUse: 35, buyQuantity: 900, memo: '詰め替え用', updatedAt: date },
      { id: 'demo-2', name: 'ボディソープ', category: 'バス・スキンケア', unit: 'mL', quantity: 180, reorderAt: 120, dailyUse: 12, buyQuantity: 450, memo: '', updatedAt: date },
      { id: 'demo-3', name: 'キッチンペーパー', category: 'キッチン', unit: 'ロール', quantity: 3, reorderAt: 1, dailyUse: 0.08, buyQuantity: 4, memo: '', updatedAt: date },
      { id: 'demo-4', name: '歯みがき粉', category: '衛生・ケア', unit: 'g', quantity: 75, reorderAt: 30, dailyUse: 2, buyQuantity: 120, memo: '', updatedAt: date },
      { id: 'demo-5', name: '浴室用洗剤', category: '洗濯・掃除', unit: 'mL', quantity: 50, reorderAt: 80, dailyUse: 8, buyQuantity: 500, memo: '', updatedAt: date },
    ],
    movements: [
      { id: 'demo-log-1', itemId: 'demo-1', kind: 'consume', quantity: 140, date: daysAgo(12) },
      { id: 'demo-log-2', itemId: 'demo-1', kind: 'consume', quantity: 120, date: daysAgo(2) },
      { id: 'demo-log-3', itemId: 'demo-2', kind: 'purchase', quantity: 450, date: daysAgo(15), price: 498, store: 'サンプル店' },
      { id: 'demo-log-4', itemId: 'demo-5', kind: 'consume', quantity: 60, date: daysAgo(4) },
    ],
  }
}
