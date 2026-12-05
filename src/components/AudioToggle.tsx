import { useEffect, useState } from 'react'
import { audio } from '../audio/audio'

export function AudioToggle({ inline = false }: { inline?: boolean }) {
  const [, force] = useState(0)
  const [open, setOpen] = useState(false)
  useEffect(() => audio.subscribe(() => force((x) => x + 1)), [])
  return (
    <div className={`${inline ? '' : 'audio-fab fixed bottom-4 right-4 z-50 '}flex items-center gap-2 rounded-full border border-[#785a28] bg-[#010a13]/90 px-3 py-2 text-[#c8aa6e] shadow-lg`}>
      {open && (
        <input type="range" min={0} max={1} step={0.05} value={audio.volume} aria-label="볼륨"
          onChange={(e) => { audio.unlock(); audio.setVolume(Number(e.target.value)) }} className="w-24 accent-[#c8aa6e]" />
      )}
      <button aria-label={audio.muted ? '소리 켜기' : '소리 끄기'} onClick={() => { audio.unlock(); audio.setMuted(!audio.muted) }} onContextMenu={(e) => { e.preventDefault(); setOpen((o) => !o) }} className="text-lg leading-none" title="클릭: 음소거 / 우클릭: 볼륨">
        {audio.muted || audio.volume === 0 ? '🔇' : '🔊'}
      </button>
      {audio.hasFiles === false && <span className="text-[11px] text-[#e0a050]" title="롤 클라이언트 원본 사운드가 없어 소리가 나지 않습니다">터미널에서 npm run fetch-audio</span>}
      <button aria-label="볼륨 조절" onClick={() => setOpen((o) => !o)} className="text-xs text-[#a09b8c]">{open ? '닫기' : '볼륨'}</button>
    </div>
  )
}
