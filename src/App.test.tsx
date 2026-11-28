// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
})
