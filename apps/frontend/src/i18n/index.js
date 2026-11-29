import { reactive } from 'vue';
import en from './locales/en';
import km from './locales/km';

// 支持的语言（默认中文，面向柬埔寨市场提供英语 / 高棉语）
export const LANGS = [
  { value: 'zh-CN', label: '中文', ep: 'zh-cn' },
  { value: 'en-US', label: 'English', ep: 'en' },
  { value: 'km-KM', label: 'ខ្មែរ', ep: 'km' },
];

const STORAGE_KEY = 'erp_lang';

function readStored() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return LANGS.some((l) => l.value === saved) ? saved : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

// 使用中文原文作为 key：中文环境直接回退为 key 本身，无需额外维护中文词典
export const state = reactive({ locale: readStored() });

const dicts = { 'zh-CN': null, 'en-US': en, 'km-KM': km };

function interpolate(text, params) {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) => (params[k] != null ? String(params[k]) : m));
}

export function t(key, params) {
  const locale = state.locale; // 读取响应式状态，保证切换语言时视图自动刷新
  const dict = dicts[locale];
  const text = dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  return interpolate(text, params);
}

export function setLocale(value) {
  if (!LANGS.some((l) => l.value === value)) return;
  state.locale = value;
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* ignore */
  }
  document.documentElement.setAttribute('lang', value);
}

export const currentLang = () => LANGS.find((l) => l.value === state.locale) || LANGS[0];

document.documentElement.setAttribute('lang', state.locale);

export default {
  install(app) {
    app.config.globalProperties.$t = t;
  },
};
