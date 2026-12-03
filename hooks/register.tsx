import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

const PANE = 'prompt-improver'
const isBusy = atom({ plugin: 'prompt-improver', key: 'isBusy' } as const, false)
const isArmed = atom({ plugin: 'prompt-improver', key: 'isArmed' } as const, false)
// True right after an improved draft lands in the box: the next send is the
// reviewed draft and goes through untouched.
const isReview = atom({ plugin: 'prompt-improver', key: 'isReview' } as const, false)
const STORE_KEY = 'isArmed'
const improved = atom({ plugin: 'prompt-improver', key: 'improved' } as const, null)
const note = atom({ plugin: 'prompt-improver', key: 'note' } as const, '')

// An ordered (Bayer 4x4) dither over a drifting wave, as SVG that stretches
// to the band's full width. A repeating wave (faded out at both ends) plus a
// faint Bayer pattern is quantised: luminance picks one of four palette
// colours and the darkest band turns transparent, so the edges dissolve
// pixel by pixel. The wave drifts by a CSS animation in every state:
// slow and grey when off, orange when on, fast while Haiku is working.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const PX = 2
const H = 26
const PERIOD = 360

type Rgb = readonly [number, number, number]
const hex = (h: string): Rgb => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as Rgb

// Level 0 is transparent; 1 to 3 run from deep to bright.
const LIVE = ['#000000', '#6b3324', '#c15f41', '#f2a383'].map(hex)
const IDLE = ['#000000', '#3a3a37', '#4c4c48', '#64645f'].map(hex)

type Mode = 'off' | 'on' | 'busy'

function ditherSvg(mode: Mode): string {
  const cells = BAYER.map((v, i) => {
    const g = Math.round(((v + 0.5) / 16) * 255)
    return `<rect x="${(i % 4) * PX}" y="${Math.floor(i / 4) * PX}" width="${PX}" height="${PX}" fill="rgb(${g},${g},${g})"/>`
  }).join('')
  const pal = mode === 'off' ? IDLE : LIVE
  const ch = (c: number) => pal.map(p => (p[c] ?? 0).toFixed(3)).join(' ')
  const secs = mode === 'off' ? 16 : mode === 'on' ? 8 : 2.4
  const peak = mode === 'off' ? '#b8b8b8' : '#ffffff'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${H}" shape-rendering="crispEdges">
<style>.d{animation:drift ${secs}s linear infinite}@keyframes drift{from{transform:translateX(0)}to{transform:translateX(${PERIOD}px)}}</style>
<defs>
<linearGradient id="w" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${PERIOD}" y2="0" spreadMethod="repeat">
<stop offset="0" stop-color="#333"/><stop offset="0.35" stop-color="${peak}"/><stop offset="0.6" stop-color="#555"/><stop offset="1" stop-color="#333"/>
</linearGradient>
<linearGradient id="e" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="#000"/><stop offset="0.12" stop-color="#fff"/><stop offset="0.88" stop-color="#fff"/><stop offset="1" stop-color="#000"/>
</linearGradient>
<linearGradient id="v" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#000"/><stop offset="0.3" stop-color="#fff"/><stop offset="0.7" stop-color="#fff"/><stop offset="1" stop-color="#000"/>
</linearGradient>
<mask id="m" x="0" y="0" width="100%" height="100%" maskUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="url(#e)"/></mask>
<mask id="n" x="0" y="0" width="100%" height="100%" maskUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="url(#v)"/></mask>
<pattern id="b" width="${PX * 4}" height="${PX * 4}" patternUnits="userSpaceOnUse">${cells}</pattern>
<filter id="q" x="0" y="0" width="100%" height="100%" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
<feColorMatrix type="matrix" values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  1 0 0 0 0"/>
<feComponentTransfer>
<feFuncR type="discrete" tableValues="${ch(0)}"/><feFuncG type="discrete" tableValues="${ch(1)}"/><feFuncB type="discrete" tableValues="${ch(2)}"/>
<feFuncA type="discrete" tableValues="0 1 1 1"/>
</feComponentTransfer>
</filter>
</defs>
<g filter="url(#q)">
<rect width="100%" height="100%" fill="#000"/>
<g mask="url(#n)"><g mask="url(#m)"><g class="d"><rect x="-${PERIOD}" y="0" width="6000" height="${H}" fill="url(#w)"/></g></g></g>
<rect width="100%" height="100%" fill="url(#b)" opacity="0.42"/>
</g>
</svg>`
}

const SVG = { off: ditherSvg('off'), on: ditherSvg('on'), busy: ditherSvg('busy') }

const RULES = `You rewrite draft prompts that a person will send to an AI coding assistant.
Make the draft clearer, more specific and better structured. Keep the author's intent, voice and every concrete detail (names, paths, versions). Do not invent requirements. Fix typos.
Reply with ONLY the improved prompt text: no preamble, no quotes, no commentary.`

// The desktop app never hands a mod the draft while it is typed, only the
// text at send time, and may refuse writes to its box. So: the button arms
// the improver, the next send is caught and improved with Haiku, and the
// result goes back in the box if the app lets it, else into a pane with
// Copy and Send buttons.
export const register: Register = on => {
  // Restore the saved on/off choice; $.store outlives sessions and reloads.
  on('session.start', async ($, e, next) => {
    const saved = await $.store.get(STORE_KEY)
    await update($, isArmed, () => saved === true)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const isOwn = e.origin === undefined || e.origin.kind === 'composer'
    if (!isOwn || !(await read($, isArmed))) {
      return next(e)
    }

    if (await read($, isReview)) {
      await update($, isReview, () => false)
      return next(e)
    }

    await update($, isBusy, () => true)
    try {
      const r = await $.model.complete({
        model: 'haiku',
        system: RULES,
        prompt: e.text,
        maxTokens: 4096,
        effort: 'low',
      })

      if (!r.isAnswered) {
        return { drop: 'Improve failed, so nothing was sent. Press send again to send your draft as it is.' }
      }

      const text = r.text.trim()
      const filled = await $.prompt.fill({ text, mode: 'replace' })
      if (filled.isFilled) {
        await update($, isReview, () => true)
        return { drop: 'Improved draft is in the prompt box. Review it and send when ready.' }
      }

      await update($, improved, () => text)
      await update($, note, () => `Prompt box refused the write (${filled.refusal ?? 'a hook'}).`)
      void $.ui.open({ id: PANE, title: 'Improved prompt', focus: true })
      return { drop: 'Improved draft is in the Improved prompt pane. Copy it or send it from there.' }
    } finally {
      await update($, isBusy, () => false)
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const text = await read($, improved)
    const why = await read($, note)

    if (text === null) {
      return (
        <Box flexDirection="column">
          <Text dimColor>No improved prompt yet. Arm Improve prompt above the box, then press send.</Text>
        </Box>
      )
    }

    const copy = async () => {
      const done = await $.ui.copy({ text, surface: e.surface })
      $.ui.toast(done.isCopied ? 'Copied. Paste it in the box and send.' : `Copy failed (${done.reason}). Select the text and copy it by hand.`)
    }
    const send = async () => {
      await update($, improved, () => null)
      await $.prompt.submit({ text })
    }
    const discard = () => update($, improved, () => null)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Button key="send" variant="primary" label="Send this" onPress={send} />
          <Button key="copy" label="Copy" onPress={copy} />
          <Button key="discard" label="Discard" onPress={discard} />
        </Box>
        {text.split('\n').map(line => (
          <Text>{line === '' ? ' ' : line}</Text>
        ))}
        <Text dimColor>{why}</Text>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const busy = await read($, isBusy)
    const armed = await read($, isArmed)
    const review = await read($, isReview)
    const { Box, Button, Text } = $.ui.resolve(e)
    const els = $.ui.resolve(e)
    const strip = 'Svg' in els
      ? (() => {
          const { Svg } = els
          // All three strips stay mounted with fixed keys and sources, so
          // each frame loads once and keeps animating; a toggle only flips
          // which one is displayed. Swapping one Svg's source reloaded its
          // frame and showed it repainting partway through the change.
          const mode: Mode = busy ? 'busy' : armed ? 'on' : 'off'
          return (
            <Box key="strip" flexGrow={1} flexShrink={1} minWidth={0}>
              {(['off', 'on', 'busy'] as const).map(m => (
                <Box key={`strip-${m}`} flexGrow={1} display={m === mode ? 'flex' : 'none'}>
                  <Svg source={SVG[m]} alt="Dithered gradient" height={H} isInteractive />
                </Box>
              ))}
            </Box>
          )
        })()
      : null

    if (busy) {
      return (
        <Box flexDirection="row" alignItems="center" justifyContent="flex-end" gap={1}>
          {strip}
          <Text dimColor>Improving your draft...</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="row" alignItems="center" justifyContent="flex-end" gap={1}>
        {strip}
        <Button
          key="improve"
          label={armed ? 'Improve: ON' : 'Improve: OFF'}
          onPress={async () => {
            const nowOn = !(await read($, isArmed))
            await update($, isArmed, () => nowOn)
            await update($, isReview, () => false)
            await $.store.set(STORE_KEY, nowOn)
          }}
        />
        {armed && review ? <Text dimColor>next send goes as is</Text> : null}
      </Box>
    )
  })
}
