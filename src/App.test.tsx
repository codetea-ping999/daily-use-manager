// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App'

const change = (container: HTMLElement, id: string, value: string) => {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)
  if (!input) throw new Error(`Missing input ${id}`)
  fireEvent.change(input, { target: { value } })
}

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

describe('Daily Use Manager の画面操作', () => {
  it('購入から使い切りまで記録すると、補充周期を学習する', () => {
    const { container } = render(<App />)
    fireEvent.click(screen.getAllByRole('button', { name: '商品を追加' })[0])
    change(container, 'item-name', 'テスト洗剤')
    change(container, 'item-quantity', '0')
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))

    fireEvent.click(screen.getByRole('button', { name: '日用品・在庫' }))
    const row = container.querySelector('.item-tile')!
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'テスト洗剤の購入を記録' }))
    change(container, 'movement-amount', '10')
    fireEvent.click(screen.getByRole('button', { name: '記録する' }))

    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'テスト洗剤の使用を記録' }))
    fireEvent.click(screen.getByRole('button', { name: '使い切った' }))
    fireEvent.click(screen.getByRole('button', { name: '記録する' }))

    expect(within(row as HTMLElement).getByText(/使い切り実績/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '購入・使用履歴' }))
    expect(screen.getByText('使い切りを記録')).toBeTruthy()
    expect(screen.getByText('購入・消費サイクル開始')).toBeTruthy()
  })

  it('カメラがない環境でもコードを入力し、商品登録へ引き継げる', () => {
    const { container } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '日用品・在庫' }))
    fireEvent.click(screen.getByRole('button', { name: 'バーコード' }))
    change(container, 'scanner-code', '4901234567894')
    fireEvent.click(screen.getByRole('button', { name: /検索 \/ 登録/ }))

    expect((container.querySelector<HTMLInputElement>('#item-barcode'))?.value).toBe('4901234567894')
    change(container, 'item-name', 'スキャンした商品')
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))

    fireEvent.click(screen.getByRole('button', { name: 'バーコード' }))
    change(container, 'scanner-code', '4901234567894')
    fireEvent.click(screen.getByRole('button', { name: /検索 \/ 登録/ }))
    expect(container.querySelector('#item-name')).toBeNull()
    expect(screen.getByText('スキャンした商品')).toBeTruthy()
  })
  it('サンプルを削除すると、サンプル商品に紐づく新しい履歴も消える', () => {
    const { container } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /サンプル/ }))
    fireEvent.click(screen.getByRole('button', { name: '日用品・在庫' }))
    const row = container.querySelector('.item-tile')!
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: /の購入を記録/ }))
    fireEvent.click(screen.getByRole('button', { name: '記録する' }))
    window.confirm = () => true
    fireEvent.click(screen.getByRole('button', { name: /サンプルを削除/ }))
    const stored = JSON.parse(localStorage.getItem('daily-use-manager:v2')!)
    expect(stored.items).toHaveLength(0)
    expect(stored.movements).toHaveLength(0)
  })

  it('別タブで保存された内容を取り込み、古いスナップショットで上書きしない', () => {
    const { container } = render(<App />)
    const other = { version: 2, items: [{ id: 'z', name: '他タブの商品', category: 'その他', unit: '個', quantity: 2, reorderAt: 1, dailyUse: 0, buyQuantity: 1, location: '', barcode: '', expiryDate: '', memo: '', updatedAt: '2026-11-29' }], movements: [], checked: [], planned: [] }
    act(() => {
      localStorage.setItem('daily-use-manager:v2', JSON.stringify(other))
      window.dispatchEvent(new StorageEvent('storage', { key: 'daily-use-manager:v2' }))
    })
    fireEvent.click(screen.getByRole('button', { name: '日用品・在庫' }))
    expect(container.textContent).toContain('他タブの商品')
    expect(JSON.parse(localStorage.getItem('daily-use-manager:v2')!).items).toHaveLength(1)
  })

  it('在庫がある商品の単位は編集できない', () => {
    const { container } = render(<App />)
    fireEvent.click(screen.getAllByRole('button', { name: '商品を追加' })[0])
    change(container, 'item-name', '単位ロック')
    fireEvent.click(screen.getByRole('button', { name: '保存する' }))
    fireEvent.click(screen.getByRole('button', { name: '日用品・在庫' }))
    fireEvent.click(screen.getByRole('button', { name: '単位ロックを編集' }))
    expect(container.querySelector<HTMLInputElement>('#item-unit')!.disabled).toBe(true)
  })

  it('棚卸し中に別タブで在庫が変わっても、触っていない行は上書きしない', () => {
    render(<App />)
    const item = (id: string, name: string, quantity: number) => ({ id, name, category: 'その他', unit: '個', quantity, reorderAt: 1, dailyUse: 0, buyQuantity: 1, location: '', barcode: '', expiryDate: '', memo: '', updatedAt: '2026-11-29' })
    const publish = (items: ReturnType<typeof item>[]) => act(() => {
      localStorage.setItem('daily-use-manager:v2', JSON.stringify({ version: 2, items, movements: [], checked: [], planned: [] }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'daily-use-manager:v2' }))
    })
    publish([item('a', '商品A', 2), item('b', '商品B', 5)])
    fireEvent.click(screen.getByRole('button', { name: '日用品・在庫' }))
    fireEvent.click(screen.getByRole('button', { name: /まとめて棚卸し/ }))
    // Another tab records a purchase of A while the dialog is open.
    publish([item('a', '商品A', 12), item('b', '商品B', 5)])
    const inputA = screen.getByLabelText('商品Aの棚卸し数量') as HTMLInputElement
    expect(inputA.value).toBe('12')
    fireEvent.change(screen.getByLabelText('商品Bの棚卸し数量'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: /変更を記録/ }))
    const saved = JSON.parse(localStorage.getItem('daily-use-manager:v2')!)
    expect(saved.items.find((i: { id: string }) => i.id === 'a').quantity).toBe(12)
    expect(saved.items.find((i: { id: string }) => i.id === 'b').quantity).toBe(4)
  })
})
