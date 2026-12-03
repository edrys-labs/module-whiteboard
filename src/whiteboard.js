import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Excalidraw, hashElementsVersion } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { bindBoard, boardContent, sharePointer } from './sync'
import { language, t } from './i18n'

// awareness of the room (Edrys.getState): pointers, selections and names
const AWARENESS = 'whiteboard'

// Every boolean is opt-in (as `synchronize` in the other edrys modules):
// edrys's settings form saves `false` for each boolean the teacher leaves
// alone, so a default-true flag would be switched off by merely saving it.
const DEFAULTS = {
  synchronize: false,
}

const COLORS = ['#e03131', '#2f9e44', '#1971c2', '#f08c00', '#9c36b5', '#0c8599', '#e8590c', '#5c940d']

// fonts are copied next to the build (npm run build), so the board needs no CDN
window.EXCALIDRAW_ASSET_PATH = new URL('./', location.href).href

const status = document.getElementById('status')
const container = document.getElementById('board')

// Excalidraw's own locale for each language, so its menus and tools follow too
const EXCALIDRAW_LANG = { de: 'de-DE', uk: 'uk-UA', ar: 'ar-SA', es: 'es-ES' }

// the error on screen, drawn again when the language changes
let failed = null

function drawStatus() {
  status.textContent = failed ? t('error', { error: failed.message || failed }) : t('loading')
}

function showError(error) {
  console.error(error)
  failed = error
  drawStatus()
  status.hidden = false
  container.hidden = true
}

drawStatus()
Edrys.onLanguage?.(drawStatus)

// Edrys leaves a config that isn't JSON as a string, and the settings form
// saves blank fields as '': both fall back to the defaults.
function readConfig() {
  const config = Edrys.module.config
  const given =
    config && typeof config === 'object'
      ? Object.fromEntries(Object.entries(config).filter(([, v]) => v !== '' && v != null))
      : {}
  return { ...DEFAULTS, ...given }
}

/** A colour per user, the same on every peer. */
function colorOf(name) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return COLORS[Math.abs(hash) % COLORS.length]
}

/**
 * The room's state map. It can be missing for a moment (e.g. a room that has no
 * state yet when the module loads), so wait for it instead of failing.
 */
function roomState() {
  return new Promise((resolve) => {
    const check = () => {
      const room = Edrys.getState()
      if (room) resolve(room)
      return !!room
    }
    if (!check()) Edrys.onUpdate(check)
  })
}

// the classroom's light or dark theme, which edrys.js puts on <html>; the
// device's when the page is opened on its own
const darkScheme = matchMedia('(prefers-color-scheme: dark)')
const theme = () => document.documentElement.dataset.theme || (darkScheme.matches ? 'dark' : 'light')

/**
 * Whether the board is shared, shown in Excalidraw's top-right corner. `unsaved()` says
 * whether the browser refused to keep a local board.
 */
function syncBadge(sync, unsaved = () => false) {
  return () => {
    const state = sync ? 'shared' : unsaved() ? 'unsaved' : 'local'
    return createElement('span', { className: 'sync-badge', 'data-sync': state, role: 'status' }, t(state))
  }
}

/**
 * Show the editor. Excalidraw sizes itself to the container when it mounts, so show it first.
 * Its theme and language are props: render again with the same props when the classroom's
 * theme or the user's language changes. Neither touches the drawing.
 */
function mount(props) {
  status.hidden = true
  container.hidden = false
  const root = createRoot(container)
  // reads `props` on every render, so a caller may change a prop and render again
  const render = () =>
    root.render(createElement(Excalidraw, { theme: theme(), langCode: EXCALIDRAW_LANG[language()] || 'en', ...props }))
  render()
  Edrys.onTheme?.(render)
  darkScheme.addEventListener('change', render)
  Edrys.onLanguage?.(() => {
    // a new function, so Excalidraw (memoized on its props) draws the badge again
    props.renderTopRightUI = props.renderTopRightUI.bind(null)
    render()
  })
  return render
}

// Without synchronize, the drawing is kept in this person's browser (per class and
// room, by Edrys.setItem), so a reload or a room change does not lose it. Elements
// only: pasted images would soon fill the browser's storage (about 5 MB), so image
// elements are left out and do not come back after a reload.
const LOCAL_KEY = 'whiteboard-local'

const keptElements = (elements) => elements.filter((e) => !e.isDeleted && e.type !== 'image')

function savedElements() {
  try {
    const saved = JSON.parse(Edrys.getItem(LOCAL_KEY))
    if (Array.isArray(saved)) return saved
  } catch (error) {
    console.warn('Could not restore the local board:', error)
  }
  return []
}

/** A board of this peer's own: nothing is shared. */
function mountLocal() {
  const initial = savedElements()
  let saved = hashElementsVersion(initial)
  let unsaved = false
  let pending = null
  let timer

  const save = () => {
    clearTimeout(timer)
    if (!pending) return
    const elements = pending
    pending = null
    let failed = false
    try {
      Edrys.setItem(LOCAL_KEY, JSON.stringify(elements))
    } catch (error) {
      console.warn('Could not save the local board:', error)
      failed = true
    }
    if (failed !== unsaved) {
      unsaved = failed
      // a new function, so Excalidraw (memoized on its props) draws the badge again
      props.renderTopRightUI = syncBadge(false, () => unsaved)
      render()
    }
  }
  // a reload within the debounce still keeps the last stroke
  addEventListener('pagehide', save)

  const props = {
    initialData: { elements: initial },
    renderTopRightUI: syncBadge(false, () => unsaved),
    // onChange also fires on every pointer move: save only when the drawing changed
    onChange: (elements) => {
      const kept = keptElements(elements)
      const version = hashElementsVersion(kept)
      if (version === saved) return
      saved = version
      pending = kept
      clearTimeout(timer)
      timer = setTimeout(save, 500)
    },
    excalidrawAPI: (api) => {
      // the e2e tests (edrys-module-tests) read the scene through it
      window.excalidrawAPI = api
    },
  }
  const render = mount(props)
}

/** The room's board, drawn on together. */
async function mountShared() {
  const room = await roomState()
  const awareness = Edrys.getState(AWARENESS, 'Awareness')
  let published
  const publishUser = () => {
    const name = Edrys.liveUser?.username || Edrys.liveUser?.displayName || Edrys.username
    if (name === published) return
    published = name
    awareness.setLocalStateField('user', { name, color: colorOf(Edrys.username) })
  }
  publishUser()
  Edrys.onUpdate(publishUser)

  // The room's state map can be replaced after we got it (edrys-Lite hands the module an
  // older doc first, and recreates a room's map when it goes missing). Bind to whichever
  // map is current, and rebind when it changes.
  let api
  let bound
  let unbind
  const bind = () => {
    const current = Edrys.getState()
    if (!api || !current || current === bound) return
    unbind?.()
    bound = current
    unbind = bindBoard(api, current, awareness)
  }
  Edrys.onUpdate(() => {
    try {
      bind()
    } catch (error) {
      showError(error)
    }
  })

  mount({
    initialData: boardContent(room),
    renderTopRightUI: syncBadge(true),
    excalidrawAPI: (excalidrawAPI) => {
      // Excalidraw hands over its API before it has mounted, and drops updateScene calls until
      // then (React: "Can't call setState on a component that is not yet mounted"). Bind on its
      // first change after loading initialData.
      const stop = excalidrawAPI.onChange((_, appState) => {
        if (api || appState.isLoading) return
        stop()
        api = excalidrawAPI
        try {
          bind()
          // the e2e tests (edrys-module-tests) read the scene through it
          window.excalidrawAPI = api
        } catch (error) {
          showError(error)
        }
      })
    },
    onPointerUpdate: (payload) => sharePointer(awareness, payload),
  })

  addEventListener('pagehide', () => {
    unbind?.()
    awareness.setLocalState(null)
  })
}

// The module frame is re-created on every room change, so all of this runs once.
Edrys.onReady(async () => {
  try {
    if (readConfig().synchronize === true) await mountShared()
    else mountLocal()
  } catch (error) {
    showError(error)
  }
})
