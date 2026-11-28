import { describe, expect, it } from 'vitest'
import { applyStocktake, demoData, emptyData, expiryStatus, isValidData, itemForecast, migrateData, purchasePrice, recordMovement, usageRate, type Item, type Movement } from './domain'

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
