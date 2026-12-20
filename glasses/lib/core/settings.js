// GENERATED from core/settings.js by tools/sync-core.js. Edit core/settings.js, not this copy.
// core/settings.js
// Capability switches shown on the lens System panel. "auto" tries the real device and falls back to the mock;
// the camera is only real or scripted, so a failed read is reported, never replaced by a scripted tube.

export const SETTING_ITEMS = Object.freeze([
  { key: 'voice', label: 'VOICE', options: ['auto', 'real', 'mock'] },
  { key: 'camera', label: 'CAMERA', options: ['real', 'mock'] },
  { key: 'vision', label: 'AI LABEL CHECK', options: ['auto', 'real', 'mock', 'off'] },
  { key: 'nod', label: 'NOD TO CONFIRM', options: ['on', 'off'] },
  { key: 'sound', label: 'SOUND EFFECTS', options: ['on', 'off'] },
  { key: 'speech', label: 'SPOKEN ALERTS', options: ['on', 'off'] },
  { key: 'heard', label: 'SHOW WHAT I HEARD', options: ['on', 'off'] },
  { key: 'link', label: 'LAPTOP LINK', options: ['off', 'on'] },
]);

const STORAGE_KEY = 'bench-check-settings-v2';
const BASE_DEFAULTS = Object.fromEntries(SETTING_ITEMS.map((i) => [i.key, i.options[0]]));
const valid = (key, value) => SETTING_ITEMS.some((i) => i.key === key && i.options.includes(value));

function load(storage) {
  try {
    const raw = storage?.get(STORAGE_KEY);
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Only switches that differ from the build's defaults are stored, so a new build's default reaches untouched switches. */
export function createSettings({ storage = null, log = () => {}, defaults = {} } = {}) {
  const DEFAULTS = { ...BASE_DEFAULTS };
  for (const item of SETTING_ITEMS) {
    if (Object.prototype.hasOwnProperty.call(defaults, item.key) && valid(item.key, defaults[item.key])) DEFAULTS[item.key] = defaults[item.key];
  }
  const values = { ...DEFAULTS };
  const saved = load(storage);
  for (const item of SETTING_ITEMS) {
    if (Object.prototype.hasOwnProperty.call(saved, item.key) && valid(item.key, saved[item.key])) values[item.key] = saved[item.key];
  }
  const listeners = new Set();
  log('settings', JSON.stringify(values));

  function save() {
    try {
      const overrides = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== DEFAULTS[k]));
      storage?.set(STORAGE_KEY, JSON.stringify(overrides));
    } catch (err) {
      log('settings', 'save failed', String(err?.message || err));
    }
  }

  return {
    get: (key) => values[key],
    all: () => ({ ...values }),
    set(key, value) {
      const item = SETTING_ITEMS.find((i) => i.key === key);
      if (!item || !item.options.includes(value) || values[key] === value) return false;
      values[key] = value;
      save();
      log('settings', `${key} = ${value}`);
      for (const fn of listeners) fn(key, value);
      return true;
    },
    cycle(key) {
      const item = SETTING_ITEMS.find((i) => i.key === key);
      if (!item) return null;
      const next = item.options[(item.options.indexOf(values[key]) + 1) % item.options.length];
      this.set(key, next);
      return next;
    },
    reset() {
      Object.assign(values, DEFAULTS);
      save();
      for (const item of SETTING_ITEMS) for (const fn of listeners) fn(item.key, values[item.key]);
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** wx storage when present, otherwise in-memory. */
export function deviceStorage(wx) {
  const memory = new Map();
  return {
    get(key) {
      try {
        if (wx && typeof wx.getStorageSync === 'function') return wx.getStorageSync(key);
      } catch {
        // fall through to memory
      }
      return memory.get(key);
    },
    set(key, value) {
      memory.set(key, value);
      if (wx && typeof wx.setStorageSync === 'function') wx.setStorageSync(key, value);
    },
  };
}
