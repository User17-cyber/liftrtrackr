// Installed app (GitHub Pages): data in this device's IndexedDB, photo analysis through the
// Anthropic API with the key saved in Settings, plus Anthropic's web search for foods USDA lacks.
// The claude.ai build swaps in platform-claude.js.
import { analyzeMeal as callApi, coachChat, blobToBase64 } from './ai.js';
import { getApiKey, getModel, getWebLookup, getFdcKey, initDeviceSettings } from './device-settings.js';
import { brandedTool } from './branded.js';

export const kind = 'device';
export { openStore } from './store.js';
export const canSearchWeb = () => getWebLookup();
// Whether photo and description estimates can run now, or need a key first.
export const aiReady = () => !!getApiKey();

// buildPrompt({tools, web, submit, branded}) returns the instruction text for these capabilities.
// imageBlobs are the meal photos in order (the prompt says what each shows).
export async function analyzeMeal({ buildPrompt, imageBlobs = [], search, extraTools = [], signal, onStep, thorough = false }) {
  const apiKey = getApiKey();
  if (!apiKey) throw { code: 'no_key' };
  if (navigator.onLine === false) throw { code: 'offline' };
  const images = await Promise.all(imageBlobs.map(blobToBase64));
  return callApi({
    apiKey, model: getModel(), images, signal, onStep, web: getWebLookup(), effort: thorough ? 'high' : 'medium',
    tools: [search, ...extraTools, brandedTool({ apiKey: getFdcKey(), onStep })],
    prompt: web => buildPrompt({ tools: true, web, submit: true, branded: true }),
  });
}

// The Coach tab. The log goes in as the first user turn so the instructions stay a cacheable prefix.
export async function coachReply({ rules, data, turns, signal, onText }) {
  const apiKey = getApiKey();
  if (!apiKey) throw { code: 'no_key' };
  if (navigator.onLine === false) throw { code: 'offline' };
  return coachChat({ apiKey, system: rules, messages: [{ role: 'user', content: data }, ...turns], signal, onText });
}

export function initPlatformSettings(ctx) {
  initDeviceSettings(ctx);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
