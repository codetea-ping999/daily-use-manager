import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, ScanLine } from 'lucide-react'
import { isProductBarcode } from './domain'

type Props = { onDetected: (barcode: string) => void }

/** カメラ画像は端末内でのみ解析し、サーバーには送らない。 */
export default function BarcodeScanner({ onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const detected = useRef(false)
  const callbackRef = useRef(onDetected)
  callbackRef.current = onDetected
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    let stop: (() => void) | undefined
    const preview = videoRef.current
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('カメラにはHTTPSまたはlocalhostが必要です。手入力をご利用ください。')
      setStatus('error')
      return
    }

    const start = async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        if (cancelled || !preview) return
        const reader = new BrowserMultiFormatReader()
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: 'environment' } } },
          preview,
          (result, _scanError, activeControls) => {
            if (!result || detected.current || cancelled) return
            const code = result.getText().trim()
            if (!isProductBarcode(code)) return // JAN/EAN/UPC等の数字コードを受け付ける
            detected.current = true
            activeControls.stop()
            navigator.vibrate?.(60)
            callbackRef.current(code)
          },
        )
        if (cancelled || detected.current) controls.stop()
        else { stop = () => controls.stop(); setStatus('scanning') }
      } catch (cause) {
        if (cancelled || detected.current) return
        const name = cause instanceof Error ? cause.name : ''
        setError(name === 'NotAllowedError' ? 'カメラの使用が許可されていません。ブラウザの権限設定をご確認ください。'
          : name === 'NotFoundError' ? '利用できるカメラが見つかりませんでした。'
            : 'カメラを起動できませんでした。手入力をご利用ください。')
        setStatus('error')
      }
    }
    void start()
    return () => {
      cancelled = true
      stop?.()
      const stream = preview?.srcObject
      if (typeof MediaStream !== 'undefined' && stream instanceof MediaStream) {
        stream.getTracks().forEach((track) => track.stop())
      }
    }
  }, [])

  return <div className="scanner-body">
    <div className="scanner-view">
      <video ref={videoRef} playsInline muted autoPlay aria-label="JANコード読み取りカメラ" />
      {status !== 'error' && <div className="scan-target" aria-hidden="true"><span /><ScanLine size={32} /></div>}
      {status === 'error' && <div className="scanner-unavailable"><CameraOff size={30} /><span>カメラを利用できません</span></div>}
    </div>
    {status === 'error' ? <p className="scanner-error" role="alert">{error}</p>
      : <p className="scanner-hint"><Camera size={16} /> {status === 'starting' ? 'カメラを準備しています…' : '商品のバーコードを枠の中に合わせてください'}</p>}
    <p className="scanner-privacy">画像は端末内で解析され、送信・保存されません。</p>
  </div>
}
