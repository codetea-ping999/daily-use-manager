import { describe, expect, it } from 'vitest'
import { demoData, emptyData, isValidData, itemForecast, recordMovement, usageRate, type Item, type Movement } from './domain'

const item: Item = {
  id: 'a', name: '洗剤', category: '洗濯・掃除', unit: 'mL', quantity: 350,
  reorderAt: 100, dailyUse: 25, buyQuantity: 900, memo: '', updatedAt: '2026-11-29',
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
    expect(isValidData({ ...emptyData(), version: 2 })).toBe(false)
    const invalid = demoData()
    invalid.items[0].quantity = -2
    expect(isValidData(invalid)).toBe(false)
    expect(isValidData(null)).toBe(false)
  })
})
