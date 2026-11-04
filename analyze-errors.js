// What the photo analyzer says when reaching Claude fails, by error code (see platform.js).
import { kind } from './platform.js';

export const ERRORS = {
  no_key: 'Add your Anthropic API key in Settings to analyze photos. Searching foods works without one.',
  unavailable: 'Photo analysis works when this page is open on claude.ai and you are signed in. You can still search foods.',
  not_granted: 'Claude access was declined for this page, so photo analysis is off. You can still search foods.',
  sampling_disabled: 'Claude is not available on this account, so photo analysis is off. You can still search foods.',
  session_expired: 'Your claude.ai session expired. Sign in again, then retry.',
  image_rejected: 'Claude could not use that image. Try a JPEG or PNG under 20 MB.',
  images_unavailable: 'This view cannot send photos to Claude. Describe the meal instead, or search foods.',
  empty_completion: 'Claude returned nothing. Try again, perhaps with a short description.',
  prompt_too_large: 'That description is too long. Shorten it and try again.',
  bad_key: 'Anthropic rejected your API key. Check it in Settings.',
  no_access: 'Your API key can’t use this model. Check its permissions in the Anthropic Console, or pick another model in Settings.',
  no_model: 'Your Anthropic account doesn’t have access to this model. Pick another one in Settings.',
  rate_limited: kind === 'claude'
    ? 'You’ve reached your Claude usage limit for now, or sent several requests in a row. Limits reset within a few hours; meanwhile you can enter calories and macros yourself or search foods.'
    : 'Anthropic is rate-limiting your key, or its spend limit was reached. Wait a minute, then try again.',
  offline: 'Couldn’t reach Anthropic. Check your connection; you can still search foods.',
  refused: 'Claude declined to analyze this. Try a different photo or description.',
  truncated: 'Claude’s answer was cut off. Try again, or describe fewer foods at once.',
  incomplete: 'Claude didn’t finish matching foods. Try again, or add details in the text box.',
  invalid_json: 'Claude’s answer couldn’t be read. Analyze again to retry.',
  bad_request: 'The request was rejected. Try a different photo, or a JPEG or PNG under 20 MB.',
};
export const SETTINGS_CODES = new Set(['no_key', 'bad_key', 'no_access', 'no_model']);
export const errorText = e => (e?.code === 'too_many_images' ? `Claude can take ${e.max} photos at a time here. Remove one and try again.` : ERRORS[e?.code]);
