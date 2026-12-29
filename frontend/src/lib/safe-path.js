/** Where the application starts. The website is at "/". */
export const APP_HOME = '/o';

/** Only paths of this application: a link must not send someone elsewhere after login. */
export function safePath(value) {
  if (!value?.startsWith('/') || /^\/[/\\]/.test(value) || /[\u0000-\u001f\\]/.test(value)) return APP_HOME;
  return value;
}
export const loginPath = (next, params = {}) =>
  `/login?${new URLSearchParams({ ...(next && next !== APP_HOME && { next }), ...params })}`.replace(/\?$/, '');
