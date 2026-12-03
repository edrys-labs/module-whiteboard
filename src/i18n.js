// The module's own texts in the classroom's languages; Edrys.language picks one,
// English when it or a text is missing
const TEXTS = {
  en: {
    loading: 'Loading whiteboard…',
    error: 'Could not open the whiteboard: {error}',
    shared: 'Shared with this room',
    unsaved: 'Only you · not saved in this browser',
    local: 'Only you see this board',
  },
  de: {
    loading: 'Whiteboard wird geladen…',
    error: 'Das Whiteboard konnte nicht geöffnet werden: {error}',
    shared: 'Mit diesem Raum geteilt',
    unsaved: 'Nur du · nicht in diesem Browser gespeichert',
    local: 'Nur du siehst dieses Board',
  },
  uk: {
    loading: 'Завантаження дошки…',
    error: 'Не вдалося відкрити дошку: {error}',
    shared: 'Спільна з цією кімнатою',
    unsaved: 'Лише ви · не збережено в цьому браузері',
    local: 'Цю дошку бачите лише ви',
  },
  ar: {
    loading: 'جارٍ تحميل السبورة…',
    error: 'تعذر فتح السبورة: {error}',
    shared: 'مشتركة مع هذه الغرفة',
    unsaved: 'أنت فقط · غير محفوظة في هذا المتصفح',
    local: 'أنت فقط ترى هذه السبورة',
  },
  es: {
    loading: 'Cargando pizarra…',
    error: 'No se pudo abrir la pizarra: {error}',
    shared: 'Compartida con esta sala',
    unsaved: 'Solo tú · no guardada en este navegador',
    local: 'Solo tú ves esta pizarra',
  },
}

export const language = () => (Edrys.language || 'en').split('-')[0]

export function t(key, vars = {}) {
  const texts = TEXTS[language()] || TEXTS.en
  return (texts[key] || TEXTS.en[key]).replace(/\{(\w+)\}/g, (_, name) => vars[name])
}

for (const lang in TEXTS) {
  console.assert(Object.keys(TEXTS[lang]).join() === Object.keys(TEXTS.en).join(), `Whiteboard: texts of ${lang}`)
}
