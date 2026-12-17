import type { ReactElement } from 'react'
import type { AppIconName } from '@shared/settings'

/** The three app icons, drawn inline so Settings can show them without loading files. */
function Margin({ size }: { size: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <clipPath id="ai-m-c">
          <rect x="24" y="24" width="464" height="464" rx="112" />
        </clipPath>
        <linearGradient id="ai-m-p" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFDF7" />
          <stop offset="1" stopColor="#F1EBDD" />
        </linearGradient>
      </defs>
      <rect x="24" y="24" width="464" height="464" rx="112" fill="url(#ai-m-p)" />
      <g clipPath="url(#ai-m-c)">
        <g stroke="#6E8DB8" strokeOpacity="0.32" strokeWidth="7">
          <path d="M24 176 H488" />
          <path d="M24 256 H488" />
          <path d="M24 336 H488" />
          <path d="M24 416 H488" />
        </g>
        <path d="M150 24 V488" stroke="#C4543C" strokeWidth="12" strokeOpacity="0.85" />
      </g>
      <path d="M104 330 C 140 262, 176 228, 210 246 C 244 264, 240 360, 284 358 C 330 356, 336 224, 378 208" fill="none" stroke="#1F1D1A" strokeWidth="40" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="400" cy="168" r="34" fill="#A8492A" />
      <rect x="25" y="25" width="462" height="462" rx="111" fill="none" stroke="#1F1D1A" strokeOpacity="0.14" strokeWidth="2" />
    </svg>
  )
}

function Notch({ size }: { size: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <clipPath id="ai-n-c">
          <rect x="24" y="24" width="464" height="464" rx="112" />
        </clipPath>
        <linearGradient id="ai-n-p" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFDF7" />
          <stop offset="1" stopColor="#F1EBDD" />
        </linearGradient>
      </defs>
      <rect x="24" y="24" width="464" height="464" rx="112" fill="url(#ai-n-p)" />
      <g clipPath="url(#ai-n-c)">
        <path d="M124 24 H388 C 372 24 362 34 362 52 V82 C 362 112 342 128 312 128 H200 C 170 128 150 112 150 82 V52 C 150 34 140 24 124 24 Z" fill="#141210" />
        <circle cx="208" cy="78" r="17" fill="#E58B68" />
        <rect x="238" y="70" width="74" height="16" rx="8" fill="#F4EFE2" fillOpacity="0.9" />
      </g>
      <path d="M112 352 C 146 286, 178 254, 208 270 C 240 287, 238 382, 280 380 C 324 378, 334 252, 384 232" fill="none" stroke="#A8492A" strokeWidth="40" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="25" y="25" width="462" height="462" rx="111" fill="none" stroke="#1F1D1A" strokeOpacity="0.14" strokeWidth="2" />
    </svg>
  )
}

function Squiggle({ size }: { size: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id="ai-s-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2A2724" />
          <stop offset="1" stopColor="#171513" />
        </linearGradient>
      </defs>
      <rect x="24" y="24" width="464" height="464" rx="112" fill="url(#ai-s-g)" />
      <rect x="25.5" y="25.5" width="461" height="461" rx="110.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.07" strokeWidth="3" />
      <path d="M120 322 C 150 258, 180 222, 210 238 C 242 255, 240 352, 282 350 C 326 348, 330 214, 366 200" fill="none" stroke="#F4EFE2" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="390" cy="158" r="38" fill="#E58B68" />
    </svg>
  )
}

export const APP_ICON_INFO: Record<AppIconName, { label: string; Art: (p: { size: number }) => ReactElement }> = {
  margin: { label: 'Margin line', Art: Margin },
  notch: { label: 'Notch', Art: Notch },
  squiggle: { label: 'Squiggle', Art: Squiggle }
}

/** Pick Margin's app icon. The taskbar and Alt+Tab switch at once. */
export function AppIconPicker({ value, onChange }: { value: AppIconName; onChange: (v: AppIconName) => void }): ReactElement {
  return (
    <div className="sp-appicons" role="radiogroup" aria-label="App icon">
      {(Object.keys(APP_ICON_INFO) as AppIconName[]).map((k) => {
        const { label, Art } = APP_ICON_INFO[k]
        return (
          <button key={k} type="button" role="radio" aria-checked={value === k} className={`sp-appicon${value === k ? ' is-selected' : ''}`} onClick={() => onChange(k)}>
            <Art size={52} />
            <span>{label}</span>
          </button>
        )
      })}
    </div>
  )
}
