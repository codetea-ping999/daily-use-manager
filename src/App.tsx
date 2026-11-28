import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Check,
  CheckCircle2, ChevronDown, CircleHelp, ClipboardList, Download, Droplets, Edit3,
  FileUp, Home, Menu, MoreHorizontal, Package, Plus, Search, Settings, ShoppingBag,
  ShoppingCart, Sparkles, Trash2, TrendingDown, X,
} from 'lucide-react'
import {
  CATEGORIES, demoData, emptyData, formatNumber, formatYen, isValidData, itemForecast,
  recordMovement, STORAGE_KEY, todayISO, type AppData, type Category, type Item, type Movement,
} from './domain'

type Page = 'overview' | 'inventory' | 'shopping' | 'history' | 'settings'
type MovementKind = Movement['kind']
type ItemDraft = Omit<Item, 'id' | 'updatedAt'>

const NAV: { id: Page; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'ダッシュボード', icon: Home },
  { id: 'inventory', label: '日用品・在庫', icon: Package },
  { id: 'shopping', label: '買い物リスト', icon: ShoppingCart },
  { id: 'history', label: '購入・使用履歴', icon: BarChart3 },
  { id: 'settings', label: 'データ管理', icon: Settings },
]

const categoryIcon: Record<Category, string> = {
  '洗濯・掃除': '🧺', 'バス・スキンケア': '🧴', 'キッチン': '🍽️', '衛生・ケア': '🪥', 'その他': '📦',
}
const categoryTint: Record<Category, string> = {
  '洗濯・掃除': 'violet', 'バス・スキンケア': 'sky', 'キッチン': 'amber', '衛生・ケア': 'mint', 'その他': 'gray',
}
const defaultDraft = (): ItemDraft => ({
  name: '', category: '洗濯・掃除', unit: '個', quantity: 1, reorderAt: 1,
  dailyUse: 0, buyQuantity: 1, memo: '',
})
const createId = () => globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2)}`

function readData(): AppData {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return emptyData()
    const parsed: unknown = JSON.parse(stored)
    return isValidData(parsed) ? parsed : emptyData()
  } catch { return emptyData() }
}

function labelForMovement(m: Movement) {
  return m.kind === 'purchase' ? '購入・補充' : m.kind === 'consume' ? '使用・消費' : '在庫調整'
}

function StatusPill({ item, movements }: { item: Item; movements: Movement[] }) {
  const forecast = itemForecast(item, movements)
  if (forecast.empty) return <span className="status status-danger"><span className="status-dot" />在庫なし</span>
  if (forecast.urgent) return <span className="status status-warning"><span className="status-dot" />補充が必要</span>
  return <span className="status status-good"><span className="status-dot" />在庫あり</span>
}

function ItemTile({ item, movements, onLog, onEdit, onPlan, planned }: {
  item: Item; movements: Movement[]; onLog: (item: Item, kind: MovementKind) => void
  onEdit: (item: Item) => void; onPlan: (id: string) => void; planned: boolean
}) {
  const f = itemForecast(item, movements)
  const fill = item.quantity === 0 ? 0 : Math.min(100, Math.round(item.quantity / Math.max(item.reorderAt * 3, item.quantity, 1) * 100))
  return <div className="item-tile">
    <div className={`product-emoji ${categoryTint[item.category]}`}>{categoryIcon[item.category]}</div>
    <div className="item-main">
      <div className="item-heading"><h3>{item.name}</h3><StatusPill item={item} movements={movements} /></div>
      <div className="item-sub">{item.category}<span className="dot-separator">·</span>{item.memo || 'メモなし'}</div>
      <div className="stock-meter"><div className={`stock-fill ${f.urgent ? 'low' : ''}`} style={{ width: `${fill}%` }} /></div>
      <div className="item-footer"><span>補充ライン {formatNumber(item.reorderAt)} {item.unit}</span><span>{f.rate > 0 ? `${formatNumber(f.rate)} ${item.unit}/日（${f.source}） · 約${f.daysLeft}日分` : '消費ペース未設定'}</span></div>
    </div>
    <div className="item-side"><div className="item-qty"><strong>{formatNumber(item.quantity)}</strong><span> {item.unit}</span></div>
      <div className="item-actions">
        <button className="small-outline" onClick={() => onLog(item, 'consume')} aria-label={`${item.name}の使用を記録`}><ArrowDownRight size={15} /> 使用</button>
        <button className="small-outline" onClick={() => onLog(item, 'purchase')} aria-label={`${item.name}の購入を記録`}><Plus size={15} /> 補充</button>
        <button className="icon-btn subtle" onClick={() => onPlan(item.id)} title={planned ? '買い物リストから外す' : '買い物リストに追加'} aria-label={`${item.name}の買い物リストを切り替え`}><ShoppingBag size={17} className={planned ? 'text-accent' : ''} /></button>
        <button className="icon-btn subtle" onClick={() => onEdit(item)} aria-label={`${item.name}を編集`}><MoreHorizontal size={18} /></button>
      </div>
    </div>
  </div>
}

function ItemModal({ initial, onClose, onSave, onDelete }: {
  initial: Item | null; onClose: () => void; onSave: (draft: ItemDraft) => void; onDelete: (item: Item) => void
}) {
  const [draft, setDraft] = useState<ItemDraft>(() => initial ? {
    name: initial.name, category: initial.category, unit: initial.unit, quantity: initial.quantity,
    reorderAt: initial.reorderAt, dailyUse: initial.dailyUse, buyQuantity: initial.buyQuantity, memo: initial.memo,
  } : defaultDraft())
  const [error, setError] = useState('')
  const set = <K extends keyof ItemDraft>(key: K, value: ItemDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <form className="modal-panel" onSubmit={(e) => {
      e.preventDefault()
      if (!draft.name.trim() || !draft.unit.trim()) return setError('商品名と単位を入力してください')
      if ([draft.quantity, draft.reorderAt, draft.dailyUse, draft.buyQuantity].some((n) => !Number.isFinite(n) || n < 0)) return setError('数量には0以上の数値を入力してください')
      onSave({ ...draft, name: draft.name.trim(), unit: draft.unit.trim() })
    }}>
      <div className="modal-head"><div><div className="eyebrow">ITEM DETAILS</div><h2>{initial ? '日用品を編集' : '新しい日用品を登録'}</h2></div><button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる"><X size={20} /></button></div>
      <div className="form-field"><label htmlFor="item-name">商品名 <span className="required">*</span></label><input id="item-name" autoFocus maxLength={80} value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="例：液体洗濯洗剤" required /></div>
      <div className="form-two"><div className="form-field"><label htmlFor="item-category">カテゴリ</label><select id="item-category" value={draft.category} onChange={(e) => set('category', e.target.value as Category)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="form-field"><label htmlFor="item-unit">管理単位 <span className="required">*</span></label><input id="item-unit" value={draft.unit} maxLength={20} onChange={(e) => set('unit', e.target.value)} placeholder="個 / mL / g" required /></div></div>
      <div className="form-two"><div className="form-field"><label htmlFor="item-quantity">現在の在庫</label><input id="item-quantity" type="number" min="0" step="any" disabled={!!initial} value={draft.quantity} onChange={(e) => set('quantity', Number(e.target.value))} /></div>
        <div className="form-field"><label htmlFor="item-reorder">補充ライン</label><input id="item-reorder" type="number" min="0" step="any" value={draft.reorderAt} onChange={(e) => set('reorderAt', Number(e.target.value))} /></div></div>
      {initial && <p className="form-hint">在庫数の変更は「使用・補充・在庫調整」から履歴付きで記録できます。</p>}
      <div className="form-two"><div className="form-field"><label htmlFor="item-daily">1日あたりの使用目安</label><input id="item-daily" type="number" min="0" step="any" value={draft.dailyUse} onChange={(e) => set('dailyUse', Number(e.target.value))} /></div>
        <div className="form-field"><label htmlFor="item-buy">通常の購入量</label><input id="item-buy" type="number" min="0" step="any" value={draft.buyQuantity} onChange={(e) => set('buyQuantity', Number(e.target.value))} /></div></div>
      <p className="form-hint">使用履歴が十分に貯まるまでは、1日の目安から残日数を計算します。</p>
      <div className="form-field"><label htmlFor="item-memo">メモ</label><textarea id="item-memo" rows={2} maxLength={250} value={draft.memo} onChange={(e) => set('memo', e.target.value)} placeholder="型番・お気に入りの銘柄など" /></div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="modal-footer">{initial && <button type="button" className="danger-link" onClick={() => onDelete(initial)}><Trash2 size={16} /> 削除</button>}<span className="push" /><button type="button" className="btn btn-secondary" onClick={onClose}>キャンセル</button><button type="submit" className="btn btn-primary"><Check size={17} /> 保存する</button></div>
    </form>
  </div>
}

function MovementModal({ item, kind: initialKind, onClose, onSave }: {
  item: Item; kind: MovementKind; onClose: () => void; onSave: (kind: MovementKind, amount: number, date: string, price?: number, store?: string) => void
}) {
  const [kind, setKind] = useState<MovementKind>(initialKind)
  const [amount, setAmount] = useState(String(initialKind === 'purchase' ? item.buyQuantity || 1 : 1))
  const [date, setDate] = useState(todayISO())
  const [price, setPrice] = useState('')
  const [store, setStore] = useState('')
  const [error, setError] = useState('')
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <form className="modal-panel narrow" onSubmit={(e) => {
      e.preventDefault()
      const value = Number(amount)
      if (amount.trim() === '' || !Number.isFinite(value) || value < 0 || (kind !== 'adjust' && value === 0)) return setError('有効な数量を入力してください')
      if (kind === 'consume' && value > item.quantity) return setError('現在の在庫を超えています')
      if (kind === 'purchase' && price !== '' && (!Number.isFinite(Number(price)) || Number(price) < 0)) return setError('購入金額を確認してください')
      if (!date || date > todayISO()) return setError('未来の日付は指定できません')
      onSave(kind, value, date, kind === 'purchase' && price !== '' ? Number(price) : undefined, kind === 'purchase' ? store : undefined)
    }}>
      <div className="modal-head"><div><div className="eyebrow">STOCK ACTIVITY</div><h2>{item.name}</h2><p className="muted">現在の在庫：{formatNumber(item.quantity)} {item.unit}</p></div><button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる"><X size={20} /></button></div>
      <div className="segmented">{([['consume', '使った'], ['purchase', '買った'], ['adjust', '在庫調整']] as const).map(([id, label]) => <button type="button" className={kind === id ? 'selected' : ''} key={id} onClick={() => { setKind(id); setAmount(String(id === 'adjust' ? item.quantity : id === 'purchase' ? item.buyQuantity || 1 : 1)); setError('') }}>{label}</button>)}</div>
      <div className="form-field"><label htmlFor="movement-amount">{kind === 'adjust' ? '調整後の在庫数' : kind === 'purchase' ? '購入数量' : '使用数量'}（{item.unit}）</label><input id="movement-amount" type="number" min="0" step="any" autoFocus required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      <div className="form-field"><label htmlFor="movement-date">日付</label><input id="movement-date" type="date" max={todayISO()} required value={date} onChange={(e) => setDate(e.target.value)} /></div>
      {kind === 'purchase' && <div className="form-two"><div className="form-field"><label htmlFor="movement-price">購入金額（円・任意）</label><input id="movement-price" type="number" min="0" step="1" placeholder="例：598" value={price} onChange={(e) => setPrice(e.target.value)} /></div><div className="form-field"><label htmlFor="movement-store">購入店（任意）</label><input id="movement-store" maxLength={80} placeholder="店舗名" value={store} onChange={(e) => setStore(e.target.value)} /></div></div>}
      {kind === 'adjust' && <p className="form-hint">実際の数を入力すると、その値に在庫を合わせます。差分は履歴に残ります。</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={onClose}>キャンセル</button><button type="submit" className="btn btn-primary">記録する <ArrowRight size={17} /></button></div>
    </form>
  </div>
}

export default function App() {
  const [data, setData] = useState<AppData>(readData)
  const [page, setPage] = useState<Page>('overview')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('すべて')
  const [sort, setSort] = useState('priority')
  const [itemModal, setItemModal] = useState<Item | 'new' | undefined>()
  const [movementModal, setMovementModal] = useState<{ item: Item; kind: MovementKind } | null>(null)
  const [message, setMessage] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)
  const uploadRef = useRef<HTMLInputElement>(null)

  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)) } catch { setMessage('保存に失敗しました。ブラウザの空き容量を確認してください') } }, [data])
  useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(''), 3500); return () => window.clearTimeout(timer) }, [message])

  const metrics = useMemo(() => {
    const urgent = data.items.filter((i) => itemForecast(i, data.movements).urgent)
    const shopping = data.items.filter((i) => itemForecast(i, data.movements).urgent || data.planned.includes(i.id))
    const thirtyDaysAgo = new Date(); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29)
    const cutoff = thirtyDaysAgo.toLocaleDateString('sv-SE')
    const spent = data.movements.filter((m) => m.kind === 'purchase' && m.date >= cutoff).reduce((sum, m) => sum + (m.price ?? 0), 0)
    const loggedPurchases = data.movements.filter((m) => m.kind === 'purchase' && m.date >= cutoff && m.price !== undefined).length
    return { urgent, shopping, spent, loggedPurchases }
  }, [data])
  const isDemo = data.items.some((i) => i.id.startsWith('demo-'))
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ja-JP')
    return data.items.filter((i) => (category === 'すべて' || i.category === category) && (!query || `${i.name} ${i.category} ${i.memo}`.toLocaleLowerCase('ja-JP').includes(query))).sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'ja')
      if (sort === 'recent') return b.updatedAt.localeCompare(a.updatedAt)
      const af = itemForecast(a, data.movements), bf = itemForecast(b, data.movements)
      return Number(bf.urgent) - Number(af.urgent) || (af.daysToReorder ?? Infinity) - (bf.daysToReorder ?? Infinity) || a.name.localeCompare(b.name, 'ja')
    })
  }, [search, category, sort, data])

  const update = (fn: (previous: AppData) => AppData) => setData(fn)
  const setRoute = (next: Page) => { setPage(next); setMobileMenu(false); setSearch(''); setCategory('すべて') }
  const saveItem = (draft: ItemDraft) => {
    if (itemModal && itemModal !== 'new') {
      const id = itemModal.id
      update((d) => ({ ...d, items: d.items.map((i) => i.id === id ? { ...i, ...draft, quantity: i.quantity, updatedAt: todayISO() } : i) }))
      setMessage('商品情報を更新しました')
    } else {
      const item: Item = { ...draft, id: createId(), updatedAt: todayISO() }
      update((d) => ({ ...d, items: [...d.items, item] }))
      setMessage('新しい日用品を追加しました')
    }
    setItemModal(undefined)
  }
  const deleteItem = (item: Item) => {
    if (!window.confirm(`「${item.name}」と関連する購入・使用履歴を削除しますか？ この操作は元に戻せません。`)) return
    update((d) => ({ ...d, items: d.items.filter((i) => i.id !== item.id), movements: d.movements.filter((m) => m.itemId !== item.id), checked: d.checked.filter((id) => id !== item.id), planned: d.planned.filter((id) => id !== item.id) }))
    setItemModal(undefined)
    setMessage('商品を削除しました')
  }
  const saveMovement = (kind: MovementKind, amount: number, date: string, price?: number, store?: string) => {
    if (!movementModal) return
    const item = data.items.find((i) => i.id === movementModal.item.id)
    if (!item) return
    const next = recordMovement(item, kind, amount)
    const movement: Movement = { id: createId(), itemId: item.id, kind, quantity: kind === 'adjust' ? amount - item.quantity : amount, date, ...(price !== undefined ? { price } : {}), ...(store?.trim() ? { store: store.trim() } : {}) }
    update((d) => ({ ...d, items: d.items.map((i) => i.id === item.id ? next : i), movements: [movement, ...d.movements], planned: kind === 'purchase' ? d.planned.filter((id) => id !== item.id) : d.planned, checked: kind === 'purchase' ? d.checked.filter((id) => id !== item.id) : d.checked }))
    setMovementModal(null)
    setMessage('在庫と履歴を更新しました')
  }
  const togglePlanned = (id: string) => update((d) => ({ ...d, planned: d.planned.includes(id) ? d.planned.filter((i) => i !== id) : [...d.planned, id] }))
  const toggleChecked = (id: string) => update((d) => ({ ...d, checked: d.checked.includes(id) ? d.checked.filter((i) => i !== id) : [...d.checked, id] }))
  const downloadBackup = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a'); link.href = url; link.download = `daily-use-backup-${todayISO()}.json`; link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMessage('バックアップを保存しました')
  }
  const importBackup = async (file?: File) => {
    if (!file) return
    try {
      if (file.size > 5_000_000) throw new Error('ファイルが大きすぎます（5MBまで）')
      const imported: unknown = JSON.parse(await file.text())
      if (!isValidData(imported)) throw new Error('対応していないバックアップ形式です')
      if (!window.confirm('現在のデータをバックアップの内容で上書きします。続行しますか？')) return
      setData(imported)
      setMessage('バックアップを読み込みました')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'ファイルを読み込めませんでした') }
    finally { if (uploadRef.current) uploadRef.current.value = '' }
  }
  const recent = [...data.movements].sort((a, b) => b.date.localeCompare(a.date))

  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenu ? 'mobile-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><Droplets size={24} strokeWidth={2.3} /></div><div><strong>daily<span>use.</span></strong><small>暮らしを、ちょうどよく。</small></div></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="navigation">{NAV.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setRoute(id)} className={`nav-item ${page === id ? 'active' : ''}`}><Icon size={19} /><span>{label}</span>{id === 'shopping' && metrics.shopping.length > 0 && <span className="nav-count">{metrics.shopping.length}</span>}</button>)}</nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-tip"><div className="tip-icon"><Sparkles size={18} /></div><strong>小さな管理で、大きな余裕。</strong><p>使ったら記録するだけ。買い忘れを少しずつ減らしましょう。</p></div>
      <div className="sidebar-bottom"><div className="profile-avatar">DU</div><div><strong>My household</strong><small>パーソナルスペース</small></div><span className="online-dot" /></div>
    </aside>
    {mobileMenu && <button className="sidebar-scrim" onClick={() => setMobileMenu(false)} aria-label="メニューを閉じる" />}
    <main className="main">
      <header className="topbar"><div className="topbar-left"><button className="mobile-trigger icon-btn" onClick={() => setMobileMenu(true)} aria-label="メニューを開く"><Menu size={23} /></button><span className="breadcrumbs">Workspace <span>/</span> <strong>{NAV.find((n) => n.id === page)?.label}</strong></span></div><div className="topbar-right"><span className="today-badge"><span className="today-dot" /> {new Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date())}</span><button className="btn btn-primary top-add" onClick={() => setItemModal('new')}><Plus size={17} /> <span>商品を追加</span></button></div></header>
      <div className="content">
        {isDemo && <div className="demo-banner"><CircleHelp size={17} /><span>サンプルデータを表示しています。実際の在庫ではありません。</span><button onClick={() => { if (window.confirm('サンプル商品とサンプル履歴だけを削除しますか？')) setData((d) => ({ ...d, items: d.items.filter((i) => !i.id.startsWith('demo-')), movements: d.movements.filter((m) => !m.id.startsWith('demo-')), planned: d.planned.filter((id) => !id.startsWith('demo-')), checked: d.checked.filter((id) => !id.startsWith('demo-')) })) }}>サンプルを削除 <X size={14} /></button></div>}

        {page === 'overview' && <>
          <div className="page-heading"><div><div className="eyebrow">YOUR DAILY OVERVIEW</div><h1>おかえりなさい <span className="wave">✳</span></h1><p>今日のストック状況を、ひと目でチェックしましょう。</p></div><button className="btn btn-secondary heading-action" onClick={() => setRoute('inventory')}>在庫一覧を見る <ArrowRight size={17} /></button></div>
          <div className="hero"><div className="hero-copy"><div className="hero-kicker"><Sparkles size={15} /> DAILY INSIGHT</div><h2>{metrics.urgent.length ? `そろそろ補充したいものが ${metrics.urgent.length} 点あります。` : '日用品のストック、いい感じです。'}</h2><p>{metrics.urgent.length ? '残量と消費ペースから、買い忘れそうなものをまとめました。' : '毎日のちょっとした記録が、買い物の安心につながります。'}</p><button onClick={() => setRoute(metrics.urgent.length ? 'shopping' : 'inventory')}> {metrics.urgent.length ? '買い物リストを確認' : 'ストックを確認'} <ArrowRight size={17} /></button></div><div className="hero-illustration" aria-hidden="true"><span className="bubble bubble-one" /><span className="bubble bubble-two" /><div className="hero-bag"><ShoppingBag size={90} strokeWidth={1.35} /><div className="hero-check"><Check size={23} /></div></div><div className="hero-spark spark-one">✦</div><div className="hero-spark spark-two">✳</div></div></div>
          <div className="metric-grid"><div className="metric-card"><div className="metric-top"><span>登録アイテム</span><span className="metric-icon blue"><Package size={19} /></span></div><div className="metric-value">{data.items.length}<small> 点</small></div><div className="metric-note"><CheckCircle2 size={14} /> 管理している日用品</div></div>
            <div className="metric-card"><div className="metric-top"><span>補充が必要</span><span className="metric-icon coral"><AlertCircle size={19} /></span></div><div className="metric-value">{metrics.urgent.length}<small> 点</small></div><div className="metric-note">{metrics.urgent.length ? <><span className="pulse-dot" /> 買い忘れに注意</> : <><CheckCircle2 size={14} /> いまのところ安心</>}</div></div>
            <div className="metric-card"><div className="metric-top"><span>買い物リスト</span><span className="metric-icon purple"><ShoppingCart size={19} /></span></div><div className="metric-value">{metrics.shopping.length}<small> 点</small></div><div className="metric-note"><ClipboardList size={14} /> チェック済み {data.checked.filter((id) => metrics.shopping.some((i) => i.id === id)).length} 点</div></div>
            <div className="metric-card"><div className="metric-top"><span>直近30日の記録支出</span><span className="metric-icon green"><TrendingDown size={19} /></span></div><div className="metric-value money">{formatYen(metrics.spent)}</div><div className="metric-note"><Activity size={14} /> 金額入力あり {metrics.loggedPurchases} 件</div></div></div>
          <div className="dashboard-grid"><section className="surface section-stock"><div className="section-heading"><div><h2>在庫のチェック <span className="section-count">{data.items.length}</span></h2><p>補充が近いアイテムから表示しています</p></div><button className="plain-link" onClick={() => setRoute('inventory')}>すべて見る <ArrowRight size={16} /></button></div>
              {data.items.length ? <div className="stock-list">{[...data.items].sort((a, b) => Number(itemForecast(b, data.movements).urgent) - Number(itemForecast(a, data.movements).urgent)).slice(0, 4).map((item) => <ItemTile key={item.id} item={item} movements={data.movements} onLog={(i, k) => setMovementModal({ item: i, kind: k })} onEdit={setItemModal} planned={data.planned.includes(item.id)} onPlan={togglePlanned} />)}</div> : <EmptyState onSample={() => setData(demoData())} onAdd={() => setItemModal('new')} />}</section>
            <aside className="side-stack"><section className="surface upcoming"><div className="section-heading compact"><div><h2>補充アラート</h2><p>これから必要になるもの</p></div><span className="alert-icon"><AlertCircle size={18} /></span></div>{metrics.urgent.length ? <div className="alert-list">{metrics.urgent.slice(0, 4).map((item) => { const f = itemForecast(item, data.movements); return <div key={item.id} className="alert-row"><span className={`tiny-emoji ${categoryTint[item.category]}`}>{categoryIcon[item.category]}</span><div><strong>{item.name}</strong><small>{f.empty ? '在庫がありません' : f.daysToReorder === 0 ? '補充ラインに到達' : `約${f.daysToReorder}日で補充ライン`}</small></div><button className="icon-btn" onClick={() => setMovementModal({ item, kind: 'purchase' })} aria-label={`${item.name}を補充`}><Plus size={18} /></button></div> })}</div> : <div className="nothing-alert"><CheckCircle2 size={29} /><p>補充が必要な商品はありません</p></div>}<button className="side-link" onClick={() => setRoute('shopping')}>買い物リストを開く <ArrowRight size={16} /></button></section>
              <section className="quick-card"><div className="quick-visual"><Droplets size={25} /></div><h3>記録は、簡単に。</h3><p>使った量を少しずつ入力すると、補充時期の予測があなたの生活に近づきます。</p><button onClick={() => setRoute('inventory')}>使用量を記録する <ArrowRight size={16} /></button></section></aside></div>
        </>}

        {page === 'inventory' && <><PageHeading eyebrow="YOUR INVENTORY" title="日用品・在庫管理" subtitle="家にあるものを把握して、買いすぎと買い忘れを防ぎましょう。" action={<button className="btn btn-primary" onClick={() => setItemModal('new')}><Plus size={17} /> 商品を登録</button>} />
          <div className="inventory-toolbar"><div className="search-box"><Search size={18} /><input aria-label="日用品を検索" placeholder="商品名・メモを検索..." value={search} onChange={(e) => setSearch(e.target.value)} /></div><label className="select-wrap"><span className="sr-only">カテゴリ</span><select value={category} onChange={(e) => setCategory(e.target.value)}><option>すべて</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select><ChevronDown size={16} /></label><label className="select-wrap"><span className="sr-only">並び順</span><select value={sort} onChange={(e) => setSort(e.target.value)}><option value="priority">補充優先順</option><option value="name">名前順</option><option value="recent">更新順</option></select><ChevronDown size={16} /></label></div>
          <section className="surface full-list"><div className="section-heading"><div><h2>アイテム一覧 <span className="section-count">{filtered.length}</span></h2><p>使用・補充を記録すると在庫数が更新されます</p></div></div>{filtered.length ? <div className="stock-list">{filtered.map((item) => <ItemTile key={item.id} item={item} movements={data.movements} onLog={(i, k) => setMovementModal({ item: i, kind: k })} onEdit={setItemModal} planned={data.planned.includes(item.id)} onPlan={togglePlanned} />)}</div> : data.items.length ? <div className="empty-mini">条件に合うアイテムが見つかりませんでした。</div> : <EmptyState onSample={() => setData(demoData())} onAdd={() => setItemModal('new')} />}</section></>}

        {page === 'shopping' && <><PageHeading eyebrow="SHOPPING LIST" title="買い物リスト" subtitle="足りなくなる日用品をまとめて、効率よくお買い物。" />
          <div className="shopping-layout"><section className="surface shopping-panel"><div className="section-heading"><div><h2>買い足したいもの <span className="section-count">{metrics.shopping.length}</span></h2><p>補充アラートの商品は自動でリストに入ります</p></div></div>
            {metrics.shopping.length ? <div className="shopping-items">{metrics.shopping.map((item) => { const f = itemForecast(item, data.movements); const checked = data.checked.includes(item.id); return <div key={item.id} className={`shopping-row ${checked ? 'done' : ''}`}><button className={`shop-checkbox ${checked ? 'checked' : ''}`} onClick={() => toggleChecked(item.id)} aria-label={`${item.name}を${checked ? '未チェック' : 'チェック'}にする`} aria-pressed={checked}>{checked && <Check size={16} />}</button><span className={`tiny-emoji ${categoryTint[item.category]}`}>{categoryIcon[item.category]}</span><div className="shopping-info"><strong>{item.name}</strong><small>{item.buyQuantity ? `購入目安 ${formatNumber(item.buyQuantity)} ${item.unit}` : '購入数量未設定'} · 在庫 {formatNumber(item.quantity)} {item.unit}</small></div>{f.urgent && <span className="shopping-priority">要補充</span>}<button className="small-outline" onClick={() => setMovementModal({ item, kind: 'purchase' })}>購入記録 <ArrowUpRight size={14} /></button></div> })}</div> : <div className="empty-mini spacious"><CheckCircle2 size={35} /><h3>買い物リストは空です</h3><p>商品一覧から手動で追加したり、補充ラインを設定したりできます。</p></div>}
          </section><aside className="shopping-aside"><div className="summary-panel"><div className="eyebrow">SHOPPING PROGRESS</div><h3>買い物の進み具合</h3><div className="shopping-progress"><strong>{metrics.shopping.length ? Math.round(data.checked.filter((id) => metrics.shopping.some((i) => i.id === id)).length / metrics.shopping.length * 100) : 0}%</strong><span>チェック済み</span></div><div className="stock-meter large"><div className="stock-fill" style={{ width: `${metrics.shopping.length ? data.checked.filter((id) => metrics.shopping.some((i) => i.id === id)).length / metrics.shopping.length * 100 : 0}%` }} /></div><p>チェックを付けた後は「購入記録」から在庫を増やしましょう。</p></div><button className="btn btn-secondary full-width" onClick={() => setRoute('inventory')}><Plus size={17} /> 商品一覧から追加</button></aside></div></>}

        {page === 'history' && <><PageHeading eyebrow="ACTIVITY LOG" title="購入・使用履歴" subtitle="買ったもの、使ったものを振り返って消費ペースを見直せます。" />
          <div className="history-summary"><div className="surface history-stat"><span>直近30日の記録支出</span><strong>{formatYen(metrics.spent)}</strong><small>金額を記録した購入分のみ</small></div><div className="surface history-stat"><span>合計記録件数</span><strong>{data.movements.length}<small> 件</small></strong><small>購入・使用・在庫調整</small></div></div>
          <section className="surface history-panel"><div className="section-heading"><div><h2>アクティビティ</h2><p>日付の新しい順に表示</p></div></div>{recent.length ? <div className="activity-list">{recent.map((m) => { const item = data.items.find((i) => i.id === m.itemId); return <div className="activity-row" key={m.id}><span className={`activity-icon ${m.kind}`} >{m.kind === 'purchase' ? <ArrowUpRight size={18} /> : m.kind === 'consume' ? <ArrowDownRight size={18} /> : <Edit3 size={17} />}</span><div className="activity-title"><strong>{item?.name || '削除済みアイテム'}</strong><small>{labelForMovement(m)}{m.store ? ` · ${m.store}` : ''}</small></div><span className="activity-date">{m.date}</span><div className="activity-quantity"><strong>{m.kind === 'purchase' ? '+' : m.kind === 'consume' ? '-' : m.quantity > 0 ? '+' : ''}{formatNumber(m.quantity)} {item?.unit || ''}</strong>{m.price !== undefined && <small>{formatYen(m.price)}</small>}</div></div> })}</div> : <div className="empty-mini spacious"><Activity size={32} /><p>記録はまだありません。商品の使用・購入を登録してみましょう。</p></div>}</section></>}

        {page === 'settings' && <><PageHeading eyebrow="PREFERENCES & DATA" title="データ管理" subtitle="データはこのブラウザ内に保存されます。定期的なバックアップがおすすめです。" />
          <div className="settings-grid"><section className="surface setting-card"><div className="setting-icon green"><Download size={22} /></div><h2>バックアップを作成</h2><p>商品・在庫・履歴をJSONファイルに保存します。端末変更時の移行にも利用できます。</p><button className="btn btn-primary" onClick={downloadBackup}><Download size={17} /> JSONをダウンロード</button></section><section className="surface setting-card"><div className="setting-icon blue"><FileUp size={22} /></div><h2>バックアップを復元</h2><p>以前保存したJSONを読み込みます。現在のデータは上書きされます。</p><input ref={uploadRef} type="file" accept="application/json,.json" hidden onChange={(e) => { void importBackup(e.target.files?.[0]) }} /><button className="btn btn-secondary" onClick={() => uploadRef.current?.click()}><FileUp size={17} /> JSONを読み込む</button></section></div>
          <section className="surface data-note"><h2><CircleHelp size={20} /> データの取り扱いについて</h2><p>このMVPはアカウント・サーバー不要のローカル保存方式です。入力データは現在のブラウザに保存され、別の端末には自動同期されません。プライベートモードやブラウザデータの削除で消える可能性があります。</p><div className="data-actions"><button className="btn btn-secondary" onClick={() => { if (data.items.length && !window.confirm('サンプルデータを読み込むと、現在の管理データが置き換わります。続行しますか？')) return; setData(demoData()); setMessage('サンプルデータを読み込みました') }}><Sparkles size={16} /> サンプルデータを試す</button><button className="danger-link" onClick={() => { if (!window.confirm('全商品・全履歴を完全に削除します。先にバックアップを取りましたか？')) return; if (!window.confirm('本当に全データを削除しますか？ この操作は元に戻せません。')) return; setData(emptyData()); setMessage('全データを削除しました') }}><Trash2 size={16} /> 全データを削除</button></div></section></>}
      </div>
    </main>
    {itemModal !== undefined && <ItemModal key={itemModal === 'new' ? 'new' : itemModal.id} initial={itemModal === 'new' ? null : itemModal} onClose={() => setItemModal(undefined)} onSave={saveItem} onDelete={deleteItem} />}
    {movementModal && <MovementModal key={`${movementModal.item.id}-${movementModal.kind}`} item={data.items.find((i) => i.id === movementModal.item.id) || movementModal.item} kind={movementModal.kind} onClose={() => setMovementModal(null)} onSave={saveMovement} />}
    {message && <div role="status" className="toast"><CheckCircle2 size={18} />{message}<button className="icon-btn" onClick={() => setMessage('')} aria-label="通知を閉じる"><X size={15} /></button></div>}
  </div>
}

function PageHeading({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>
}

function EmptyState({ onSample, onAdd }: { onSample: () => void; onAdd: () => void }) {
  return <div className="empty-state"><div className="empty-visual"><Package size={43} strokeWidth={1.4} /></div><h3>最初の日用品を登録しましょう</h3><p>洗剤や日用品の在庫を記録すると、補充タイミングが見えるようになります。</p><div className="empty-actions"><button className="btn btn-primary" onClick={onAdd}><Plus size={17} /> 商品を追加</button><button className="btn btn-secondary" onClick={onSample}>サンプルで試す</button></div></div>
}
