// Builds this profile README and its images in the look of fredanthony.dev
// (dotted paper, ink, teal, Space Grotesk / Space Mono, the shelf and the cat),
// from the site's own content files.
//
// Usage: node scripts/generate.mjs <fredport checkout> <this repo> [folder with node_modules/playwright]
//
// The README loads its images from jsDelivr pinned to a commit, not from the
// repo itself, so GitHub sends them through its image proxy (camo) like the
// badges. Some security tools and networks block GitHub's raw file host,
// which left the profile blank. Publishing is two steps:
//   1. run this, commit and push the assets
//   2. ASSET_REF=$(git rev-parse HEAD) README_ONLY=1 node scripts/generate.mjs <fredport> <this repo>
//      then commit and push the README
// Needs Chrome installed and network access (fonts are subset from Google Fonts
// and embedded, because GitHub shows these SVGs as images, which can't load fonts).
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [site, repo, pwDir = site] = process.argv.slice(2)
const load = (f) => import(pathToFileURL(path.join(site, 'src/content', f)).href)
const { projects } = await load('projects.js')
const { certifications } = await load('certifications.js')
const { skillGroups } = await load('skills.js')
const { profile } = await load('profile.js')

const SITE = 'https://fredanthony.dev'
const HOST = 'fredanthony.dev'

// Same tokens as src/styles/base.css on the site.
const THEMES = {
  light: { paper: '#f8f7f3', card: '#fbfaf7', ink: '#1d1d1b', muted: '#74726c', faint: '#a5a39c', line: '#e2e0d8', dot: '#cfcdc5', acc: '#319b82', accStrong: '#267b66', gold: '#b98a1c', shelfLine: '#4b4a46', shelfFill: '#ffffff', plank: '#d6d4cc', cat: '#1d1d1b', catLine: '#1d1d1b', btn: '#1d1d1b', onBtn: '#f8f7f3' },
  dark: { paper: '#0b0b0c', card: '#121214', ink: '#ecebe7', muted: '#8f8e89', faint: '#5f5e5a', line: '#26262a', dot: '#38383c', acc: '#3ec3a3', accStrong: '#74d4bd', gold: '#e2b23a', shelfLine: '#c4c3be', shelfFill: '#1c1c1f', plank: '#34343a', cat: '#151517', catLine: '#5f5e5a', btn: '#ecebe7', onBtn: '#0b0b0c' },
}
const FIXED = { coral: '#f28b6b', mint: '#86d6c2', yellow: '#f6d860', blue: '#3b82f6', orange: '#e8643a', coffee: '#a0652f' }
const TAG = { credential: 'acc', completion: 'gold', training: 'blue' }

// ── fonts ────────────────────────────────────────────────────────────────────
const FONTS = {
  display: { family: 'Space Grotesk', css: "'Space Grotesk', 'Segoe UI', Helvetica, Arial, sans-serif" },
  mono: { family: 'Space Mono', css: "'Space Mono', Consolas, 'Courier New', monospace" },
  sans: { family: 'Inter', css: "'Inter', 'Segoe UI', Helvetica, Arial, sans-serif" },
}
let used = {} // "font:weight" → characters drawn in the SVG being built
const fontCache = new Map()
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
async function fontFace(key, weight, chars) {
  const text = [...new Set(chars)].sort().join('')
  const id = `${key}:${weight}:${text}`
  if (!fontCache.has(id)) {
    const fam = FONTS[key].family
    const url = `https://fonts.googleapis.com/css2?family=${fam.replace(/ /g, '+')}:wght@${weight}&text=${encodeURIComponent(text)}`
    const css = await (await fetch(url, { headers: { 'User-Agent': UA } })).text()
    const src = css.match(/url\((https:[^)]+)\)/)?.[1]
    if (!src) throw new Error(`No font for ${fam} ${weight}: ${css.slice(0, 200)}`)
    const b64 = Buffer.from(await (await fetch(src)).arrayBuffer()).toString('base64')
    fontCache.set(id, `@font-face{font-family:'${fam}';font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format('woff2')}`)
  }
  return fontCache.get(id)
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')

// A <text>; records its characters so the right glyphs get embedded.
function T(x, y, str, { f = 'sans', w = 400, size = 16, fill, anchor, ls, cls, style, extra = '' } = {}) {
  const k = `${f}:${w}`
  used[k] = (used[k] || '') + str
  return `<text ${attrs({ x, y, 'font-family': FONTS[f].css, 'font-weight': w, 'font-size': size, fill, 'text-anchor': anchor, 'letter-spacing': ls, class: cls, style, 'xml:space': 'preserve' })} ${extra}>${esc(str)}</text>`
}
// Tspans that share one <text>: [[str, {fill, w, f}], ...]
function TS(x, y, parts, { f = 'sans', w = 400, size = 16, fill, anchor } = {}) {
  const spans = parts.map(([s, o = {}]) => {
    const pf = o.f || f, pw = o.w || w
    used[`${pf}:${pw}`] = (used[`${pf}:${pw}`] || '') + s
    return `<tspan ${attrs({ fill: o.fill, 'font-weight': o.w, 'font-family': o.f ? FONTS[o.f].css : undefined, class: o.cls, style: o.style })}>${esc(s)}</tspan>`
  }).join('')
  return `<text ${attrs({ x, y, 'font-family': FONTS[f].css, 'font-weight': w, 'font-size': size, fill, 'text-anchor': anchor, 'xml:space': 'preserve' })}>${spans}</text>`
}

async function svg(w, h, title, desc, body, css = '') {
  const faces = await Promise.all(Object.entries(used).map(([k, chars]) => {
    const [f, wt] = k.split(':')
    return fontFace(f, wt, chars)
  }))
  used = {}
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title desc">
  <title id="title">${esc(title)}</title>
  <desc id="desc">${esc(desc)}</desc>
  <style>
    ${faces.join('\n    ')}
    .in { animation: rise .7s cubic-bezier(.16,1,.3,1) backwards; }
    @keyframes rise { from { opacity: 0; transform: translateY(10px); } }
    ${css}
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
  </style>
${body}
</svg>
`
}

// ── measuring and wrapping (Inter / Space Grotesk are rough, Space Mono exact) ──
const MONO_ADV = 0.612
function width(text, size, f = 'sans', w = 400) {
  if (f === 'mono') return [...text].length * size * MONO_ADV
  const k = f === 'display' ? 0.95 : 1
  const bold = w >= 600 ? 1.05 : 1
  return [...text].reduce((s, ch) => s + size * k * bold * (/[il.,:;'|!’]/.test(ch) ? 0.27 : /[frtjI()\-/]/.test(ch) ? 0.36 : /[mwMW]/.test(ch) ? 0.86 : /[A-Z0-9]/.test(ch) ? 0.66 : ch === ' ' ? 0.27 : 0.55), 0)
}
function wrap(text, size, max, f = 'sans', w = 400) {
  const lines = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && width(next, size, f, w) > max) { lines.push(line); line = word } else line = next
  }
  if (line) lines.push(line)
  return lines
}
// The site's tiny markup: **bold**, ==accent==, __underline__, [[words|emoji]].
function rich(src) {
  const words = []
  const re = /\*\*(.+?)\*\*|==(.+?)==|__(.+?)__|\[\[(.+?)\|.+?\]\]|([^*=_[]+|.)/g
  let m
  while ((m = re.exec(src))) {
    const [, b, a, u, poke, plain] = m
    const style = b ? 'bold' : a ? 'acc' : u ? 'under' : poke ? 'poke' : 'plain'
    const text = b || a || u || poke || plain
    text.split(/(\s+)/).forEach((t) => { if (t) words.push({ t, style }) })
  }
  return words
}
function wrapRich(src, size, max) {
  const lines = [[]]
  let lw = 0
  for (const wd of rich(src)) {
    const isSpace = /^\s+$/.test(wd.t)
    const ww = width(wd.t, size, 'sans', wd.style === 'plain' ? 400 : 600)
    if (!isSpace && lw + ww > max && lines.at(-1).length) {
      while (lines.at(-1).length && /^\s+$/.test(lines.at(-1).at(-1).t)) lines.at(-1).pop()
      lines.push([]); lw = 0
    }
    if (isSpace && !lines.at(-1).length) continue
    lines.at(-1).push(wd); lw += ww
  }
  return lines
}

// ── drawing pieces ───────────────────────────────────────────────────────────
// The FG mark from the logo kit (122×122 box).
function mark(x, y, h, color, accent, animate = false) {
  return `<g transform="translate(${x} ${y}) scale(${h / 122})" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="butt" stroke-linejoin="miter">
    <path d="M114 16H16V72A34 34 0 0 0 50 106H106V76H50" pathLength="1" stroke-dasharray="1 1" ${animate ? 'class="draw"' : ''}/>
    <path d="M8 46H76" pathLength="1" stroke-dasharray="1 1" ${animate ? 'class="draw2"' : ''}/>
    <rect x="92" y="38" width="16" height="16" fill="${accent}" stroke="none"/>
  </g>`
}
const markCss = `
    .draw { animation: draw .9s cubic-bezier(.65,0,.35,1) .1s both; }
    .draw2 { animation: draw .35s cubic-bezier(.3,0,.2,1) .85s both; }
    @keyframes draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }`

// Icons from src/components/Icon.jsx (24×24, stroked).
const ICONS = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m13 14 2 2 3-4"/>',
  sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8zM5 3l.6 1.4L7 5l-1.4.6L5 7l-.6-1.4L3 5l1.4-.6z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9.5 17h5l.5 4h-6z"/>',
  grid3: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
  pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 7 8.5-7"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
}
const icon = (name, x, y, size, color, sw = 2) => `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</g>`

// The site's dotted rule: two rows of small dots.
const dottedRule = (t, x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="8" fill="url(#rule)"/>`
const ruleDef = (t) => `<pattern id="rule" width="6" height="4" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="${t.dot}"/></pattern>`
const dotsDef = (t) => `<pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="13" cy="13" r="1.2" fill="${t.dot}"/></pattern>`

// The hero cat (src/components/Hero.jsx fallback drawing, 130×92 box).
function cat(t, x, y, s, { sleepy = false } = {}) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <rect x="8" y="54" width="114" height="9" rx="4.5" fill="${t.plank}"/>
    <g class="tail"><path d="M92 52c10 1 13 10 10 19-3 8 1 14 8 13" fill="none" stroke="${t.cat}" stroke-width="5" stroke-linecap="round"/></g>
    <g fill="${t.cat}" stroke="${t.catLine}" stroke-width="${t.catLine === t.cat ? 0 : 1}">
      <path d="M36 55c-3-15 10-25 28-25 17 0 30 9 30 25z"/>
      <circle cx="40" cy="38" r="13"/>
      <path d="M29.5 31 30 17l9 9zM42 26l8-9 1 14z"/>
    </g>
    <ellipse cx="36" cy="54.5" rx="5" ry="2.6" fill="${t.cat}"/>
    <ellipse cx="48" cy="54.5" rx="5" ry="2.6" fill="${t.cat}"/>
    ${sleepy
      ? `<path d="M32.5 38.5q2.5 2 5 0M42.5 38.5q2.5 2 5 0" fill="none" stroke="${FIXED.yellow}" stroke-width="1.3" stroke-linecap="round"/>`
      : `<g class="eyes" fill="${FIXED.yellow}"><ellipse cx="35" cy="38" rx="1.7" ry="2.2"/><ellipse cx="45" cy="38" rx="1.7" ry="2.2"/></g>`}
    <path d="M39 42.5h2l-1 1.2z" fill="${FIXED.coral}"/>
  </g>`
}
const catCss = `
    .tail { animation: sway 3.2s ease-in-out infinite; transform-origin: 92px 52px; }
    @keyframes sway { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(-9deg); } }
    .eyes { animation: blinkeye 5s infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes blinkeye { 0%,92%,100% { transform: scaleY(1); } 95% { transform: scaleY(.1); } }`

// The shelf doodles, each drawn in its own box from Hero.jsx.
const doodle = (t, x, y, s, inner) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${t.shelfLine}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`
const fill = (t) => `fill="${t.shelfFill}"`
const radio = (t) => `
  <path d="M28 30c0-12 8-18 20-18h16c12 0 20 6 20 18"/><path d="M82 12 92 1"/>
  <rect ${fill(t)} x="4" y="28" width="92" height="52" rx="4"/>
  <rect x="40" y="35" width="20" height="8" rx="1.5"/>
  <circle cx="25" cy="58" r="13"/><circle cx="25" cy="58" r="6.5"/><circle cx="25" cy="58" r="2" fill="${t.shelfLine}"/>
  <circle cx="75" cy="58" r="13"/><circle cx="75" cy="58" r="6.5"/><circle cx="75" cy="58" r="2" fill="${t.shelfLine}"/>
  <path class="wave" d="M100 44a14 14 0 0 1 0 28M106 38a22 22 0 0 1 0 40"/>`
const mug = (t) => `
  <g class="steam" stroke="${t.faint}"><path d="M22 30c-4-5 4-8 0-14s3-9 0-14"/><path d="M33 32c-4-5 4-8 0-14s3-9 0-14"/></g>
  <path ${fill(t)} d="M10 42h34v20a10 10 0 0 1-10 10H20a10 10 0 0 1-10-10z"/>
  <path fill="${FIXED.coffee}" stroke="none" d="M12.5 50h29v12a7.5 7.5 0 0 1-7.5 7.5H20a7.5 7.5 0 0 1-7.5-7.5z"/>
  <path d="M44 48h4a7 7 0 0 1 0 14h-4"/>
  <ellipse ${fill(t)} cx="27" cy="77" rx="22" ry="4"/>`
const speaker = (t) => `
  <rect ${fill(t)} x="4" y="8" width="24" height="40" rx="3"/>
  <circle cx="16" cy="20" r="4.5"/><circle cx="16" cy="36" r="7"/><circle cx="16" cy="36" r="2" fill="${t.shelfLine}"/>
  <path d="M32 28a8 8 0 0 1 0 12"/><path d="M35 23a14 14 0 0 1 0 22"/>`
const lamp = (t) => `
  <path ${fill(t)} d="M14 6h22l10 22H4z"/>
  <path d="M11 28 17 6M19 28l3-22M25 28V6M31 28l-3-22M39 28 33 6" opacity=".55"/>
  <path d="M25 28v48"/><path d="M37 28v10"/><circle ${fill(t)} cx="37" cy="40" r="2"/>
  <ellipse ${fill(t)} cx="25" cy="78" rx="11" ry="3.5"/>`
const CUBE = {
  instagram: '<rect width="20" height="20" x="2" y="2" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><path d="M17.5 6.5h.01"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/>',
  facebook: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
}
const cube = (t, x, y, size, name) => `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${t.shelfLine}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
    <rect x="1.5" y="1.5" width="21" height="21" ${fill(t)}/>
    <g transform="translate(3.5 3.5) scale(0.73)">${CUBE[name]}</g></g>`
const envelope = (t, x, y, s) => `<g transform="translate(${x} ${y}) scale(${s}) rotate(8 15 10)" fill="none" stroke="${t.shelfLine}" stroke-width="1.6" stroke-linejoin="round"><rect ${fill(t)} x="2" y="2" width="26" height="16" rx="1.5"/><path d="M2 2l13 10 13-10"/></g>`
function note(x, y, size, color, rot, text, t) {
  return `<g transform="translate(${x} ${y}) rotate(${rot} ${size / 2} ${size / 2})">
    <rect width="${size}" height="${size}" rx="2" fill="${color}"/>
    ${T(size / 2, size / 2 + 5, text, { f: 'mono', w: 700, size: 14, fill: '#1d1d1b', anchor: 'middle' })}</g>`
}
const shelfCss = `
    .steam path { animation: steam 2.6s ease-in-out infinite; opacity: 0; }
    .steam path:nth-child(2) { animation-delay: 1.3s; }
    @keyframes steam { 0% { opacity: 0; transform: translateY(6px); } 40% { opacity: .9; } 100% { opacity: 0; transform: translateY(-8px); } }
    .wave { animation: wave 1.6s ease-in-out infinite; }
    @keyframes wave { 50% { opacity: .25; } }`

// ── the header ───────────────────────────────────────────────────────────────
async function header(t) {
  const W = 1200, H = 660, cx = W / 2
  const name = profile.name
  // Name types itself, a caret runs ahead of it.
  const nameSize = 66, adv = nameSize * MONO_ADV, nameW = name.length * adv, nx = cx - nameW / 2, ny = 418
  const t0 = 1.1, per = 0.075, typed = t0 + name.length * per
  const chars = [...name].map((ch, i) => {
    used['mono:400'] = (used['mono:400'] || '') + ch
    return `<tspan class="ch" style="animation-delay:${(t0 + i * per).toFixed(3)}s">${esc(ch)}</tspan>`
  }).join('')
  // Roles: each types in, holds, erases. One cycle per role.
  const roleSize = 24, radv = roleSize * MONO_ADV, slot = 3.6, cycle = slot * profile.roles.length
  const lead = "I'm a "
  const roleStart = (typed + 0.4).toFixed(2)
  const leadW = width(lead, 24, 'sans', 400)
  const longest = Math.max(...profile.roles.map((r) => r.length)) * radv
  const rx = cx - (leadW + longest) / 2 + leadW, ry = 480
  let roleCss = ''
  const pct = (s) => ((s / cycle) * 100).toFixed(3)
  const roles = profile.roles.map((role, r) => {
    const s0 = r * slot + 0.2, typeEnd = s0 + role.length * 0.06, eraseAt = r * slot + slot - 0.75
    const spans = [...role].map((ch, i) => {
      used['mono:400'] = (used['mono:400'] || '') + ch
      const on = s0 + i * 0.06, off = eraseAt + (role.length - 1 - i) * 0.025
      const k = `r${r}c${i}`
      roleCss += `@keyframes ${k}{0%,${pct(on)}%{opacity:0}${(+pct(on) + 0.01).toFixed(3)}%,${pct(off)}%{opacity:1}${(+pct(off) + 0.01).toFixed(3)}%,100%{opacity:0}}.${k}{animation:${k} ${cycle}s infinite ${roleStart}s backwards;opacity:${r === 0 ? 1 : 0}}`
      return `<tspan class="${k}">${esc(ch)}</tspan>`
    }).join('')
    // caret path for this role
    const steps = []
    for (let i = 0; i <= role.length; i++) steps.push([s0 + i * 0.06, i * radv])
    for (let i = role.length; i >= 0; i--) steps.push([eraseAt + (role.length - i) * 0.025, i * radv])
    return { spans, steps, typeEnd }
  })
  const allSteps = roles.flatMap((r) => r.steps).sort((a, b) => a[0] - b[0])
  roleCss += `@keyframes rcaret{0%{transform:translateX(0)}${allSteps.map(([s, x]) => `${pct(s)}%{transform:translateX(${x.toFixed(1)}px)}`).join('')}100%{transform:translateX(0)}}`
  roleCss += `.rcaret{animation:rcaret ${cycle}s step-end infinite ${roleStart}s backwards, blink 1s steps(1) infinite;transform:translateX(${(profile.roles[0].length * radv).toFixed(1)}px)}`

  const css = `${markCss}${catCss}${shelfCss}
    .ch { animation: show .01s steps(1) backwards; }
    @keyframes show { from { fill-opacity: 0; } }
    .ncaret { animation: run ${(name.length * per).toFixed(2)}s steps(${name.length}, end) ${t0}s backwards, blink 1s steps(1) infinite ${typed.toFixed(2)}s; }
    @keyframes run { from { transform: translateX(${(-nameW).toFixed(1)}px); } }
    @keyframes blink { 50% { opacity: 0; } }
    .badge { animation: pop .5s cubic-bezier(.3,1.6,.5,1) ${(typed + 0.15).toFixed(2)}s backwards; transform-box: fill-box; transform-origin: center; }
    @keyframes pop { from { opacity: 0; transform: scale(.2) rotate(-40deg); } }
    .pulse { animation: pulse 2s ease-out infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes pulse { from { opacity: .6; transform: scale(1); } to { opacity: 0; transform: scale(2.6); } }
    ${roleCss}`

  // shelf layout (bottoms sit on the plank top)
  const plankY = 590, sx = cx - 300
  const notes = [['#f6d860', -7, ':)', 0], [FIXED.coral, 5, '<3', -16], [FIXED.mint, -3, '</>', 0]]
  const pill = 'Open to opportunities'
  const pillW = width(pill, 17, 'sans', 600) + 56
  const stats = [
    [['', {}], [profile.shortLocation, {}]],
    [[String(projects.length), { fill: t.ink, w: 700 }], [' projects built', {}]],
    [[String(certifications.length), { fill: t.ink, w: 700 }], [' certificates', {}]],
  ]
  const statW = stats.map((s) => width(s.map(([x]) => x).join(''), 17, 'sans', 400) + (s === stats[0] ? 26 : 0))
  const gap = 44
  let stx = cx - (statW.reduce((a, b) => a + b, 0) + gap * (stats.length - 1)) / 2
  const statEls = stats.map((s, i) => {
    const x = stx
    stx += statW[i] + gap
    const sep = i ? `<path d="M${x - gap / 2} ${plankY + 38}v20" stroke="${t.line}" stroke-width="1.5"/>` : ''
    const pin = i === 0 ? icon('pin', x, plankY + 37, 18, t.muted, 1.8) : ''
    return sep + pin + TS(i === 0 ? x + 26 : x, plankY + 53, s.filter(([str]) => str), { size: 17, fill: t.muted })
  }).join('\n  ')

  const body = `  <defs>${dotsDef(t)}
    <radialGradient id="fade" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="${t.paper}" stop-opacity="0"/><stop offset="1" stop-color="${t.paper}" stop-opacity=".9"/></radialGradient>
    <clipPath id="card"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="22"/></clipPath>
  </defs>
  <g clip-path="url(#card)">
    <rect width="${W}" height="${H}" fill="${t.paper}"/>
    <rect width="${W}" height="${H}" fill="url(#dots)"/>
    <rect width="${W}" height="${H}" fill="url(#fade)"/>
  </g>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="22" fill="none" stroke="${t.line}" stroke-width="2"/>
  ${mark(34, 30, 34, t.ink, t.acc, true)}
  ${T(W - 62, 54, HOST, { f: 'mono', size: 18, fill: t.muted, anchor: 'end' })}
  ${icon('external', W - 54, 40, 16, t.muted, 2)}
  <g class="in" style="animation-delay:.2s">
    <rect x="${cx - pillW / 2}" y="84" width="${pillW}" height="42" rx="21" fill="${t.card}" stroke="${t.line}" stroke-width="1.5"/>
    <circle class="pulse" cx="${cx - pillW / 2 + 24}" cy="105" r="5" fill="${t.acc}"/>
    <circle cx="${cx - pillW / 2 + 24}" cy="105" r="5" fill="${t.acc}"/>
    ${T(cx - pillW / 2 + 40, 111, pill, { size: 17, w: 600, fill: t.ink })}
  </g>
  <g class="in" style="animation-delay:.35s">${cat(t, cx - 104, 150, 1.6)}</g>
  <g class="in" style="animation-delay:.6s">${T(cx, 348, "Hey! I'm", { f: 'display', w: 700, size: 26, fill: t.faint, anchor: 'middle' })}</g>
  <text x="${nx}" y="${ny}" font-family="${FONTS.mono.css}" font-size="${nameSize}" fill="${t.ink}" xml:space="preserve">${chars}</text>
  <rect class="ncaret" x="${nx + nameW + 4}" y="${ny - 52}" width="4" height="64" fill="${FIXED.orange}"/>
  <g class="badge">
    <path transform="translate(${nx + nameW + 22} ${ny - 44}) scale(1.4)" d="M12 2.5l2.4 1.7 2.9-.2.9 2.8 2.4 1.7-1 2.7 1 2.8-2.4 1.6-.9 2.8-2.9-.1L12 21.5l-2.4-1.7-2.9.1-.9-2.8L3.4 15.5l1-2.8-1-2.7 2.4-1.7.9-2.8 2.9.2z" fill="${FIXED.blue}"/>
    <path transform="translate(${nx + nameW + 22} ${ny - 44}) scale(1.4)" d="m8.5 12 2.3 2.3 4.7-4.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <g class="in" style="animation-delay:${(typed + 0.1).toFixed(2)}s">
  ${T(rx, ry, lead, { size: 24, fill: t.muted, anchor: 'end' })}
  <text x="${rx}" y="${ry}" font-family="${FONTS.mono.css}" font-size="${roleSize}" fill="${t.acc}" xml:space="preserve">${roles.map((r, i) => `<tspan x="${rx}">${r.spans}</tspan>`).join('')}</text>
  <rect class="rcaret" x="${rx + 2}" y="${ry - 20}" width="2.5" height="26" fill="${t.acc}"/>
  </g>
  <g class="in" style="animation-delay:.9s">
    ${doodle(t, sx + 6, plankY - 84, 1, radio(t))}
    ${note(sx + 128, plankY - 44, 36, notes[0][0], notes[0][1], notes[0][2], t)}
    ${note(sx + 170, plankY - 44 + notes[1][3], 36, notes[1][0], notes[1][1], notes[1][2], t)}
    ${note(sx + 212, plankY - 44, 36, notes[2][0], notes[2][1], notes[2][2], t)}
    ${doodle(t, sx + 324, plankY - 66, 0.78, mug(t))}
    ${doodle(t, sx + 378, plankY - 42, 0.8, speaker(t))}
    ${cube(t, sx + 432, plankY - 76, 36, 'instagram')}
    ${envelope(t, sx + 470, plankY - 66, 1.25)}
    ${cube(t, sx + 412, plankY - 38, 36, 'github')}
    ${cube(t, sx + 450, plankY - 38, 36, 'linkedin')}
    ${cube(t, sx + 488, plankY - 38, 36, 'facebook')}
    ${doodle(t, sx + 548, plankY - 84, 1, lamp(t))}
    <rect x="${sx - 10}" y="${plankY}" width="620" height="8" rx="4" fill="${t.plank}"/>
  </g>
  <g class="in" style="animation-delay:1.1s">
  ${statEls}
  </g>`
  return svg(W, H, `${name} — ${profile.role}`, `Hey! I'm ${name}, a ${profile.roles.join(', ')}. ${pill}. ${profile.shortLocation}. ${projects.length} projects built, ${certifications.length} certificates. A black cat sits on a shelf above the name; below it a shelf holds a radio, sticky notes, a coffee mug, a speaker, social-media blocks and a lamp.`, body, css)
}

// ── section heading, like the site's: icon, title, dotted rule ───────────────
async function heading(t, ico, title, aside = '') {
  const W = 1200, H = 96
  const body = `  <defs>${ruleDef(t)}</defs>
  ${icon(ico, 4, 26, 36, t.acc, 2)}
  ${T(56, 58, title, { f: 'display', w: 700, size: 44, fill: t.ink })}
  ${aside ? T(W - 4, 56, aside, { f: 'mono', w: 700, size: 15, fill: t.muted, anchor: 'end', ls: 1.5 }) : ''}
  ${dottedRule(t, 4, 80, W - 8)}`
  return svg(W, H, title, aside ? `${title} — ${aside.toLowerCase()}` : title, body)
}

// ── about ────────────────────────────────────────────────────────────────────
async function about(t, photo) {
  const W = 1200, colW = 640, size = 21, lh = 34
  let y = 40
  const paras = profile.about.map((p) => {
    const lines = wrapRich(p, size, colW)
    const out = lines.map((ln) => {
      const el = TS(4, y, ln.map((wd) => [wd.t, wd.style === 'bold' ? { fill: t.ink, w: 600 } : wd.style === 'acc' ? { fill: t.acc, w: 600 } : wd.style === 'under' || wd.style === 'poke' ? { fill: t.ink, w: 600, style: `text-decoration:underline dotted ${t.faint}` } : {}]), { size, fill: t.muted })
      y += lh
      return el
    }).join('\n  ')
    y += 18
    return out
  }).join('\n  ')
  // Facts sit under the paragraphs, in three columns; the photo fills the right side.
  const px = 730, pw = W - px - 4
  const field = (x, fy, label, lines, dot) => `${T(x, fy, label.toUpperCase(), { f: 'mono', w: 700, size: 13, fill: t.muted, ls: 1.4 })}
  ${lines.map((l, i) => (dot && i === 0 ? `<circle cx="${x + 5}" cy="${fy + 23}" r="5" fill="${t.acc}"/>` : '') + T(dot && i === 0 ? x + 18 : x, fy + 29 + i * 24, l, { size: 17, w: 600, fill: t.ink })).join('')}`
  const fy = y + 22
  const H = fy + 29 + 2 * 24 + 8
  const ph = H - 10 - 4
  const body = `  <defs>${ruleDef(t)}<clipPath id="ph"><rect x="${px}" y="10" width="${pw}" height="${ph}" rx="18"/></clipPath></defs>
  ${paras}
  ${dottedRule(t, 4, y - 18, colW)}
  ${field(4, fy, 'Location', ['Calapan City,', 'Oriental Mindoro'])}
  ${field(200, fy, 'Currently', [profile.status.label], true)}
  ${field(440, fy, 'Education', ['BS Information Systems', 'City College of Calapan · 4th yr'])}
  <rect x="${px - 1}" y="9" width="${pw + 2}" height="${ph + 2}" rx="19" fill="${t.card}" stroke="${t.line}" stroke-width="2"/>
  <image x="${px}" y="10" width="${pw}" height="${ph}" preserveAspectRatio="xMidYMid slice" href="${photo}" clip-path="url(#ph)"/>`
  const plain = profile.about.map((p) => rich(p).map((w) => w.t).join('')).join(' ')
  return svg(W, H, 'About me', `${plain} Location: ${profile.location}. Currently: ${profile.status.label}. Education: ${profile.education}.`, body)
}

// ── project cards ────────────────────────────────────────────────────────────
const SHOT = { x: 14, y: 14, w: 572, h: 340 }
async function card(t, p, i, shot) {
  const W = 600, H = 640
  const no = String(i + 1).padStart(2, '0')
  const badges = p.badges.filter((b) => !p.kind.toLowerCase().includes(b.toLowerCase()))
  const kind = [p.kind, ...badges].join(' · ').toUpperCase()
  const status = p.liveUrl ? ['Live demo', t.acc, 'external'] : p.codeUrl ? ['Source', t.acc, 'code'] : ['Private', t.muted, 'lock']
  const pitch = wrap(p.pitch, 19, W - 56)
  // tech chips, wrapped
  const chips = []
  let cx = 28, cy = 0
  for (const name of p.tech) {
    const cw = width(name, 14, 'mono') + 24
    if (cx + cw > W - 28) { cx = 28; cy += 40 }
    chips.push([cx, cy, cw, name]); cx += cw + 8
  }
  const chipTop = H - 28 - 32 - cy
  let y = SHOT.y + SHOT.h + 44
  const sw = width(status[0], 15, 'sans', 600) + 46
  const nameSize = width(p.name, 30, 'display', 700) > W - 56 - sw - 28 ? 25 : 30
  const body = `  <defs><clipPath id="shot"><rect x="${SHOT.x}" y="${SHOT.y}" width="${SHOT.w}" height="${SHOT.h}" rx="12"/></clipPath></defs>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="20" fill="${t.card}" stroke="${t.line}" stroke-width="2"/>
  <rect x="${SHOT.x}" y="${SHOT.y}" width="${SHOT.w}" height="${SHOT.h}" rx="12" fill="${t.paper}"/>
  <image x="${SHOT.x}" y="${SHOT.y}" width="${SHOT.w}" height="${SHOT.h}" preserveAspectRatio="xMidYMin slice" href="${shot}" clip-path="url(#shot)"/>
  <rect x="${SHOT.x + 0.5}" y="${SHOT.y + 0.5}" width="${SHOT.w - 1}" height="${SHOT.h - 1}" rx="12" fill="none" stroke="${t.line}"/>
  <rect x="${SHOT.x + 14}" y="${SHOT.y + 14}" width="44" height="28" rx="14" fill="${t.btn}" opacity=".88"/>
  ${T(SHOT.x + 36, SHOT.y + 33, no, { f: 'mono', w: 700, size: 14, fill: t.onBtn, anchor: 'middle' })}
  ${T(28, y, kind, { f: 'mono', w: 700, size: 13, fill: t.acc, ls: 1.4 })}
  ${T(28, y + 42, p.name, { f: 'display', w: 700, size: nameSize, fill: t.ink })}
  <rect x="${W - 28 - sw}" y="${y + 16}" width="${sw}" height="34" rx="17" fill="none" stroke="${t.line}" stroke-width="1.5"/>
  ${icon(status[2], W - 28 - sw + 13, y + 24, 17, status[1], 2)}
  ${T(W - 28 - sw + 36, y + 39, status[0], { size: 15, w: 600, fill: status[1] })}
  ${pitch.map((l, k) => T(28, y + 80 + k * 28, l, { size: 19, fill: t.muted })).join('\n  ')}
  ${chips.map(([x, cyy, cw, name]) => `<rect x="${x}" y="${chipTop + cyy}" width="${cw}" height="32" rx="8" fill="${t.paper}" stroke="${t.line}" stroke-width="1.5"/>${T(x + cw / 2, chipTop + cyy + 21, name, { f: 'mono', size: 14, fill: t.ink, anchor: 'middle' })}`).join('\n  ')}`
  return svg(W, H, `${no} · ${p.name}`, `${p.name} (${p.kind}): ${p.pitch} Built with ${p.tech.join(', ')}. ${status[0]}.`, body)
}

async function moreCard(t) {
  const W = 600, H = 640
  const body = `  <defs>${dotsDef(t)}<clipPath id="c"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="20"/></clipPath></defs>
  <g clip-path="url(#c)"><rect width="${W}" height="${H}" fill="${t.paper}"/><rect width="${W}" height="${H}" fill="url(#dots)"/></g>
  <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="20" fill="none" stroke="${t.faint}" stroke-width="2" stroke-dasharray="9 7"/>
  ${cat(t, W / 2 - 98, 150, 1.5, { sleepy: true })}
  ${T(W / 2, 330, 'Every project, in full', { f: 'display', w: 700, size: 32, fill: t.ink, anchor: 'middle' })}
  ${T(W / 2, 368, 'Write-ups, demos, more screenshots', { size: 19, fill: t.muted, anchor: 'middle' })}
  <rect x="${W / 2 - 150}" y="408" width="300" height="56" rx="10" fill="${t.btn}"/>
  ${T(W / 2 - 12, 443, `${HOST}/projects`, { f: 'mono', w: 700, size: 16, fill: t.onBtn, anchor: 'middle' })}
  ${icon('external', W / 2 + 116, 428, 16, t.onBtn, 2.2)}`
  return svg(W, H, 'See every project on the site', `Full write-ups, demos and more screenshots at ${HOST}/projects.`, body, catCss)
}

// ── stack + certificates ─────────────────────────────────────────────────────
async function stack(t) {
  const W = 1200, colW = 560
  let y = 30
  const left = skillGroups.map((g) => {
    let out = T(4, y, g.title.toUpperCase(), { f: 'mono', w: 700, size: 13, fill: t.muted, ls: 1.4 })
    let x = 4, ry = y + 16
    for (const s of g.items) {
      const cw = width(s.name, 16, 'sans', 500) + 26
      if (x + cw > colW) { x = 4; ry += 44 }
      out += `<rect x="${x}" y="${ry}" width="${cw}" height="36" rx="9" fill="${t.card}" stroke="${t.line}" stroke-width="1.5"/>${T(x + cw / 2, ry + 24, s.name, { size: 16, w: 500, fill: t.ink, anchor: 'middle' })}`
      x += cw + 8
    }
    y = ry + 36 + 34
    return out
  }).join('\n  ')
  const rx = 640, rw = W - rx - 4
  let cy = 18
  const right = certifications.map((c, i) => {
    const name = wrap(c.name, 18, rw - 130, 'sans', 600)
    const color = TAG[c.tag] === 'blue' ? FIXED.blue : t[TAG[c.tag] || 'acc']
    const out = (i ? `<path d="M${rx} ${cy - 2}H${W - 4}" stroke="${t.line}" stroke-width="1.5"/>` : '') +
      `<circle cx="${rx + 7}" cy="${cy + 25}" r="6" fill="${color}"/>` +
      name.map((l, k) => T(rx + 26, cy + 31 + k * 25, l, { size: 18, w: 600, fill: t.ink })).join('') +
      T(rx + 26, cy + 31 + name.length * 25 + 2, c.issuer, { size: 15, fill: t.muted }) +
      T(W - 4, cy + 31, c.year, { f: 'mono', size: 14, fill: t.muted, anchor: 'end' })
    cy += 31 + name.length * 25 + 30
    return out
  }).join('\n  ')
  const H = Math.max(y - 30, cy) + 6
  const body = `  <path d="M${rx - 40} 10V${H - 10}" stroke="${t.line}" stroke-width="1.5" stroke-dasharray="2 6" stroke-linecap="round"/>
  ${left}
  ${right}`
  return svg(W, H, 'Tech stack and certificates', `Tech stack — ${skillGroups.map((g) => `${g.title}: ${g.items.map((s) => s.name).join(', ')}`).join('. ')}. Certificates — ${certifications.map((c) => `${c.name} (${c.issuer}, ${c.year})`).join('; ')}.`, body)
}

// ── footer: the cat asleep on the shelf ──────────────────────────────────────
async function footer(t) {
  const W = 1200, H = 230
  const css = `${catCss}${shelfCss}
    .z { animation: zz 3s ease-in-out infinite; opacity: 0; }
    .z:nth-of-type(2) { animation-delay: 1s; } .z:nth-of-type(3) { animation-delay: 2s; }
    @keyframes zz { 0% { opacity: 0; transform: translate(0,0); } 30% { opacity: 1; } 100% { opacity: 0; transform: translate(14px,-22px); } }`
  const body = `  <defs>${ruleDef(t)}</defs>
  ${dottedRule(t, 4, 6, W - 8)}
  ${cat(t, 70, 70, 1.5, { sleepy: true })}
  ${T(160, 108, 'z', { f: 'mono', w: 700, size: 16, fill: t.muted, cls: 'z' })}
  ${T(172, 96, 'z', { f: 'mono', w: 700, size: 19, fill: t.muted, cls: 'z' })}
  ${T(186, 82, 'Z', { f: 'mono', w: 700, size: 22, fill: t.muted, cls: 'z' })}
  ${doodle(t, 236, 104, 0.75, mug(t))}
  <rect x="80" y="165" width="250" height="8" rx="4" fill="${t.plank}"/>
  ${T(400, 118, 'Thanks for stopping by.', { f: 'display', w: 700, size: 36, fill: t.ink })}
  ${TS(400, 160, [['The cat is asleep, but I\'m not: ', {}], [HOST, { fill: t.acc, w: 600 }]], { size: 20, fill: t.muted })}`
  return svg(W, H, 'Thanks for stopping by', `The cat is asleep on its shelf next to a coffee mug. More at ${HOST}.`, body, css)
}

// ── screenshots, shrunk to small WebP data URLs in a real browser ────────────
const slug = (p, i) => `${String(i + 1).padStart(2, '0')}-${p.id}`
if (!process.env.README_ONLY) {
const require = createRequire(path.join(pwDir, 'package.json'))
const { chromium } = require('playwright')
const browser = await chromium.launch({ executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync) })
const page = await browser.newPage()
async function shrink(file, w, h, quality = 0.72) {
  const data = 'data:image/webp;base64,' + readFileSync(file).toString('base64')
  return page.evaluate(async ({ data, w, h, quality }) => {
    const img = new Image(); img.src = data; await img.decode()
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const scale = Math.max(w / img.width, h / img.height)
    c.getContext('2d').drawImage(img, (w - img.width * scale) / 2, 0, img.width * scale, img.height * scale)
    return c.toDataURL('image/webp', quality)
  }, { data, w, h, quality })
}
const photo = await shrink(path.join(site, 'public', profile.photo.src), 840, 900, 0.8)
const shots = {}
for (const p of projects) {
  const s = p.demo?.poster ?? p.gallery?.[0]?.src ?? p.image.src
  shots[p.id] = await shrink(path.join(site, 'public', s), 1144, 680, 0.7)
}
await browser.close()

// ── write everything ─────────────────────────────────────────────────────────
const out = path.join(repo, 'assets')
rmSync(out, { recursive: true, force: true })
mkdirSync(path.join(out, 'projects'), { recursive: true })
for (const [name, t] of Object.entries(THEMES)) {
  const w = (f, s) => writeFileSync(path.join(out, `${f}-${name}.svg`), s)
  w('header', await header(t))
  w('head-about', await heading(t, 'user', 'About me'))
  w('about', await about(t, photo))
  w('head-projects', await heading(t, 'folder', 'Projects', `${projects.length} BUILT · CLICK A CARD`))
  for (const [i, p] of projects.entries()) w(`projects/${slug(p, i)}`, await card(t, p, i, shots[p.id]))
  w('projects/more', await moreCard(t))
  w('head-stack', await heading(t, 'sparkles', 'Stack & certificates', `${certifications.length} CERTIFICATES`))
  w('stack', await stack(t))
  w('head-contrib', await heading(t, 'grid3', 'Contributions'))
  w('footer', await footer(t))
}
}

// ── the README itself ────────────────────────────────────────────────────────
const CDN = 'https://cdn.jsdelivr.net/gh/heyitsmefarid/heyitsmefarid'
const ASSETS = process.env.ASSET_REF ? `${CDN}@${process.env.ASSET_REF}/assets` : 'assets'
const pic = (base, alt, width = '100%') => `<picture><source media="(prefers-color-scheme: dark)" srcset="${ASSETS}/${base}-dark.svg"><img alt="${esc(alt)}" src="${ASSETS}/${base}-light.svg" width="${width}"></picture>`
const shield = (label, value, href, logo) => `<a href="${href}"><img alt="${esc(`${label}: ${value}`)}" src="https://img.shields.io/badge/${encodeURIComponent(label.replace(/-/g, '--').replace(/ /g, '_'))}-${encodeURIComponent(value.replace(/-/g, '--').replace(/ /g, '_'))}-319b82?style=for-the-badge&labelColor=1d1d1b${logo ? `&logo=${logo}&logoColor=f8f7f3` : ''}"></a>`
const s = profile.socials
const plainAbout = profile.about.map((p) => rich(p).map((w) => w.t).join('')).join(' ')
const cards = [
  ...projects.map((p, i) => `  <a href="${SITE}/projects/${p.id}">${pic(`projects/${slug(p, i)}`, `${String(i + 1).padStart(2, '0')} · ${p.name} (${p.kind}): ${p.pitch} Built with ${p.tech.join(', ')}.`, '49%')}</a>`),
  `  <a href="${SITE}/projects">${pic('projects/more', `See every project in full on ${HOST}`, '49%')}</a>`,
].join('\n')
const readme = `<!-- Generated by scripts/generate.mjs from the fredanthony.dev content files. Edit those and re-run; don't edit this file by hand. -->
<a href="${SITE}">${pic('header', `Hey! I'm ${profile.name}, a ${profile.roles.join(', ')}. ${profile.status.label}. ${profile.shortLocation}. ${projects.length} projects built, ${certifications.length} certificates.`)}</a>

<p align="center">
  ${shield('Site', HOST, SITE)}
  ${s.linkedin ? shield('LinkedIn', 'Fred Gallano', s.linkedin) : ''}
  ${shield('Email', 'say hi', `mailto:${s.email}`)}
</p>

<br>

${pic('head-about', 'About me')}

${pic('about', `${plainAbout} Location: ${profile.location}. Currently: ${profile.status.label}. Education: ${profile.education}.`)}

<br>

<a href="${SITE}/projects">${pic('head-projects', `Projects (${projects.length})`)}</a>

<p align="center">
${cards}
</p>

<br>

${pic('head-stack', 'Stack & certificates')}

${pic('stack', `Tech stack: ${skillGroups.flatMap((g) => g.items.map((x) => x.name)).join(', ')}. Certificates: ${certifications.map((c) => c.name).join('; ')}.`)}

<br>

${pic('head-contrib', 'Contributions')}

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${CDN}@output/snake-dark.svg">
  <img alt="A snake eating Fred's GitHub contribution graph" src="${CDN}@output/snake-light.svg" width="100%">
</picture>

<br><br>

<a href="${SITE}">${pic('footer', `Thanks for stopping by. More at ${HOST}.`)}</a>
`
writeFileSync(path.join(repo, 'README.md'), readme)
console.log('written', projects.length, 'project cards')
