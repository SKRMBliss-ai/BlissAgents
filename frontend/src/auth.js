const KEY = 'bliss-session';
const API_PREFIXES = ['/api/', 'http://localhost:3001/api/', 'https://api-vvuw6rft4q-uc.a.run.app/api/'];

const stored = () => {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
};
let session = stored();

export const readSession = () => session;

export const saveSession = (value) => {
  session = value;
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* storage blocked: signed in until reload */ }
};

export const signOut = () => {
  session = null;
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  window.location.reload();
};

// Adds the sign-in to every call to our own API, and signs out when it has expired.
export const installAuthFetch = () => {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url || String(input);
    if (!session || !API_PREFIXES.some(p => url.startsWith(p))) return realFetch(input, init);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${session.token}`);
    const res = await realFetch(input, { ...init, headers });
    if (res.status === 401) signOut();
    return res;
  };
};
