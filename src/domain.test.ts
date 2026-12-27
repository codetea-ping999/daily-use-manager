import { describe, expect, it } from 'vitest'
import { applyStocktake, completedCycles, createMovement, cycleStats, demoData, emptyData, expiryStatus, formatNumber, isProductBarcode, isValidData, itemForecast, migrateData, purchasePrice, recordMovement, usageRate, type Item, type Movement } from './domain'

const item: Item = {
  id: 'a', name: '洗剤', category: '洗濯・掃除', unit: 'mL', quantity: 350,
  reorderAt: 100, dailyUse: 25, buyQuantity: 900, location: '洗面所', barcode: '4900000000000', expiryDate: '', memo: '', updatedAt: '2026-11-29',
}

describe('消費ペースと補充予測', () => {
  it('履歴が十分でなければ使用目安を使う', () => {
    expect(usageRate(item, [], '2026-11-29')).toEqual({ rate: 25, source: '目安' })
    expect(itemForecast(item, [], '2026-11-29')).toMatchObject({ daysLeft: 14, daysToReorder: 10, urgent: false })
  })
  it('補充ライン到達と7日以内の補充を知らせる', () => {
    expect(itemForecast({ ...item, quantity: 250 }, [], '2026-11-29').urgent).toBe(true)
    expect(itemForecast({ ...item, quantity: 90 }, [], '2026-11-29').urgent).toBe(true)
    expect(itemForecast({ ...item, quantity: 0 }, [], '2026-11-29').empty).toBe(true)
  })
  it('2件以上かつ7日以上の履歴があれば実績から計算する', () => {
    const log: Movement[] = [
      { id: '1', itemId: 'a', kind: 'consume', quantity: 60, date: '2026-11-19' },
      { id: '2', itemId: 'a', kind: 'consume', quantity: 40, date: '2026-11-27' },
      { id: '3', itemId: 'a', kind: 'consume', quantity: 200, date: '2026-10-01' },
    ]
    expect(usageRate(item, log, '2026-11-29')).toEqual({ rate: 100 / 11, source: '実績' })
  })
  it('消費量が未設定の場合にゼロ除算しない', () => {
    expect(itemForecast({ ...item, dailyUse: 0 }, [], '2026-11-29')).toMatchObject({ daysLeft: null, daysToReorder: null, urgent: false })
  })
})

describe('在庫操作', () => {
  it('購入・使用・在庫調整で数が正しく変わる', () => {
    expect(recordMovement(item, 'purchase', 100).quantity).toBe(450)
    expect(recordMovement(item, 'consume', 50).quantity).toBe(300)
    expect(recordMovement(item, 'adjust', 120).quantity).toBe(120)
  })
  it('在庫を超える消費や不正な値を拒否する', () => {
    expect(() => recordMovement(item, 'consume', 400)).toThrow()
    expect(() => recordMovement(item, 'purchase', Number.NaN)).toThrow()
    expect(() => recordMovement(item, 'adjust', -1)).toThrow()
  })
})

describe('バックアップ形式', () => {
  it('空データとサンプルデータを検証できる', () => {
    expect(isValidData(emptyData())).toBe(true)
    expect(isValidData(demoData())).toBe(true)
  })
  it('未知のバージョンや無効な数量を拒否する', () => {
    expect(isValidData({ ...emptyData(), version: 99 })).toBe(false)
    const invalid = demoData()
    invalid.items[0].quantity = -2
    expect(isValidData(invalid)).toBe(false)
    expect(isValidData(null)).toBe(false)
  })
  it('以前のv1保存形式を新しい項目付きで移行する', () => {
    const { location: _location, barcode: _barcode, expiryDate: _expiryDate, ...oldItem } = item
    void [_location, _barcode, _expiryDate]
    const old = { ...emptyData(), version: 1, items: [oldItem] }
    const result = migrateData(old)
    expect(result).toMatchObject({ version: 2, items: [{ name: '洗剤', location: '', barcode: '', expiryDate: '' }] })
    expect(migrateData(result)).toEqual(result)
    expect(isValidData(old)).toBe(false)
  })
  it('期限の日付形式を検証する', () => {
    expect(isValidData({ ...emptyData(), items: [{ ...item, expiryDate: '不正な日付' }] })).toBe(false)
    expect(isValidData({ ...emptyData(), items: [item] })).toBe(true)
  })
})

describe('他の在庫ツールを参考にした追加機能', () => {
  it('棚卸しは変更がある商品の履歴だけを追加し、元の値を壊さない', () => {
    const original = { ...emptyData(), items: [item, { ...item, id: 'b', name: '紙' }] }
    const result = applyStocktake(original, { a: 300, b: 350 }, '2026-11-29', () => 'stocktake-1')
    expect(result.changed).toBe(1)
    expect(result.data.items[0].quantity).toBe(300)
    expect(result.data.movements).toMatchObject([{ id: 'stocktake-1', kind: 'adjust', quantity: -50, note: '棚卸しによる調整' }])
    expect(original.items[0].quantity).toBe(350)
    expect(applyStocktake(original, { a: 350 }, '2026-11-29', () => 'new').changed).toBe(0)
  })
  it('棚卸しに不正な数量が混じると一括で拒否する', () => {
    expect(() => applyStocktake({ ...emptyData(), items: [item] }, { a: -1 })).toThrow()
    expect(() => applyStocktake({ ...emptyData(), items: [item] }, { a: NaN })).toThrow()
  })
  it('期限を期限切れ・30日以内・期限外に分ける', () => {
    expect(expiryStatus(item, '2026-11-29').status).toBe('none')
    expect(expiryStatus({ ...item, expiryDate: '2026-11-28' }, '2026-11-29').status).toBe('expired')
    expect(expiryStatus({ ...item, expiryDate: '2026-12-15' }, '2026-11-29').status).toBe('soon')
    expect(expiryStatus({ ...item, expiryDate: '2027-02-01' }, '2026-11-29').status).toBe('ok')
  })
  it('購入履歴から前回価格と最安単価を分けて計算する', () => {
    const records: Movement[] = [
      { id: 'new', itemId: 'a', kind: 'purchase', quantity: 400, price: 600, store: 'A店', date: '2026-11-28' },
      { id: 'old', itemId: 'a', kind: 'purchase', quantity: 600, price: 480, store: 'B店', date: '2026-11-01' },
      { id: 'no-price', itemId: 'a', kind: 'purchase', quantity: 100, date: '2026-11-29' },
    ]
    expect(purchasePrice('a', records)).toMatchObject({ last: { price: 600, unitPrice: 1.5, store: 'A店' }, best: { unitPrice: 0.8, store: 'B店' } })
    expect(purchasePrice('missing', records)).toBeNull()
  })
})

describe('使い切り周期の学習', () => {
  const buy = (id: string, date: string, quantity: number, cycleStart?: boolean): Movement => ({ id, itemId: 'a', kind: 'purchase', date, quantity, ...(cycleStart ? { cycleStart: true } : {}) })
  const finish = (id: string, date: string, quantity: number): Movement => ({ id, itemId: 'a', kind: 'consume', date, quantity, runout: true })

  it('在庫ゼロで購入した日から使い切りまでの期間を学ぶ', () => {
    const history = [finish('end', '2026-11-20', 100), buy('start', '2026-11-01', 300, true)]
    expect(completedCycles('a', history, '2026-11-29')).toEqual([{ startDate: '2026-11-01', endDate: '2026-11-20', quantity: 300, days: 20 }])
    expect(cycleStats('a', history, '2026-11-29')).toMatchObject({ count: 1, averageDays: 20, dailyRate: 15, lastRunout: '2026-11-20' })
    expect(usageRate(item, history, '2026-11-29')).toEqual({ rate: 15, source: '使い切り実績' })
  })

  it('途中で買い足した数量も含め、複数周期の加重平均を使う', () => {
    const history = [
      finish('end-2', '2026-11-20', 250), buy('extra-2', '2026-11-17', 100),
      buy('start-2', '2026-11-11', 100, true),
      finish('end-1', '2026-11-10', 200), buy('start-1', '2026-11-01', 200, true),
    ]
    expect(completedCycles('a', history, '2026-11-29')).toHaveLength(2)
    expect(cycleStats('a', history, '2026-11-29')).toMatchObject({ count: 2, averageDays: 10, dailyRate: 20 })
    expect(itemForecast(item, history, '2026-11-29').daysLeft).toBe(17)
  })

  it('棚卸し調整が入った周期と開始が不明な使い切りは学習しない', () => {
    const history: Movement[] = [
      finish('end', '2026-11-20', 200),
      { id: 'adjust', itemId: 'a', kind: 'adjust', date: '2026-11-12', quantity: -10 },
      buy('start', '2026-11-01', 200, true),
    ]
    expect(cycleStats('a', history, '2026-11-29')).toBeNull()
    expect(cycleStats('a', [finish('only-end', '2026-11-20', 300)], '2026-11-29')).toBeNull()
  })

  it('使い切りをその日の大量消費と誤認せず、未来の記録も使わない', () => {
    const history: Movement[] = [
      finish('end-1', '2026-11-25', 350),
      { id: 'normal', itemId: 'a', kind: 'consume', date: '2026-11-24', quantity: 5 },
      buy('future', '2026-12-01', 350, true),
    ]
    expect(usageRate(item, history, '2026-11-29')).toEqual({ rate: 25, source: '目安' })
    expect(completedCycles('a', history, '2026-11-29')).toHaveLength(0)
  })

  it('周期フラグは対応する操作だけに許可する', () => {
    expect(isValidData({ ...emptyData(), movements: [buy('a', '2026-11-01', 10, true), finish('b', '2026-11-20', 10)] })).toBe(true)
    expect(isValidData({ ...emptyData(), movements: [{ ...buy('c', '2026-11-20', 10), runout: true }] })).toBe(false)
    expect(isValidData({ ...emptyData(), movements: [{ ...finish('d', '2026-11-20', 10), cycleStart: true }] })).toBe(false)
  })
  it('操作履歴作成時にゼロからの購入と使い切りを自動判定する', () => {
    expect(createMovement({ ...item, quantity: 0 }, 'purchase', 500, '2026-11-29', 'start').cycleStart).toBe(true)
    expect(createMovement(item, 'purchase', 500, '2026-11-29', 'top-up').cycleStart).toBeUndefined()
    expect(createMovement(item, 'consume', 350, '2026-11-29', 'end').runout).toBe(true)
    expect(createMovement(item, 'consume', 20, '2026-11-29', 'partial').runout).toBeUndefined()
    expect(createMovement(item, 'adjust', 0, '2026-11-29', 'stocktake').runout).toBeUndefined()
  })

  it('カメラ読取結果はJAN・EAN・UPCなどの長さだけを受け付ける', () => {
    expect(isProductBarcode('4901234567894')).toBe(true)
    expect(isProductBarcode('12345678')).toBe(true)
    expect(isProductBarcode('012345678901')).toBe(true)
    expect(isProductBarcode('12345678901234')).toBe(true)
    expect(isProductBarcode('12345')).toBe(false)
    expect(isProductBarcode('https://example.com')).toBe(false)
    expect(isProductBarcode('49012A4567894')).toBe(false)
  })
})

describe('recordMovement の精度', () => {
  const base = { id: 'x', name: 'x', category: 'その他', unit: 'kg', quantity: 0.1, reorderAt: 0, dailyUse: 0, buyQuantity: 1, location: '', barcode: '', expiryDate: '', memo: '', updatedAt: '2026-01-01' } as const
  it('小さな数量を丸めで失わない', () => {
    let item: Item = { ...base }
    for (let i = 0; i < 10; i++) item = recordMovement(item, 'consume', 0.0015)
    expect(item.quantity).toBe(0.085)
    expect(recordMovement({ ...base, quantity: 1 }, 'purchase', 0.0004).quantity).toBe(1.0004)
  })
})

describe('数量の表示', () => {
  it('通常の数量は小数 2 桁までで表示する', () => {
    expect(formatNumber(0)).toBe('0')
    expect(formatNumber(1234.5678)).toBe('1,234.57')
    expect(formatNumber(0.5)).toBe('0.5')
  })

  it('小さな数量を 0 に丸めない', () => {
    expect(formatNumber(0.004)).toBe('0.004')
    expect(formatNumber(-0.0015)).toBe('-0.0015')
    expect(formatNumber(0.0123456)).toBe('0.0123')
  })
})
