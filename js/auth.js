// Spotify Authorization Code + PKCE (no client secret, no backend).
import * as store from './store.js';

export const SCOPES = [
  'user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing',
  'playlist-read-private', 'playlist-read-collaborative', 'playlist-modify-private', 'playlist-modify-public',
  'user-library-read', 'user-library-modify',
].join(' ');

const TK = 'spotclean.tokens';
const VK = 'spotclean.pkce';

export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
const readTokens = () => { try { return JSON.parse(localStorage.getItem(TK)); } catch { return null; } };
export const isLoggedIn = () => !!readTokens()?.refresh_token;
export const logout = () => localStorage.removeItem(TK);

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function beginLogin() {
  const clientId = store.get('l.clientId').trim();
  if (!clientId) throw new Error('Enter your Spotify Client ID first.');
  const verifier = rand(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = rand(12);
  localStorage.setItem(VK, JSON.stringify({ verifier, state, clientId }));
  const q = new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), scope: SCOPES,
    code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.assign('https://accounts.spotify.com/authorize?' + q);
}

async function tokenRequest(params, clientId = store.get('l.clientId').trim()) {
  if (!clientId) throw new Error('Client ID missing. Paste it again and press Connect.');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.error || 'Token request failed');
  return data;
}

function saveTokens(data, prev) {
  const t = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || prev?.refresh_token,
    expires_at: Date.now() + (data.expires_in - 60) * 1000,
  };
  localStorage.setItem(TK, JSON.stringify(t));
  return t;
}

/** Call on page load. Returns 'logged-in' | 'logged-out' | throws on a failed callback. */
export async function handleCallback() {
  const p = new URLSearchParams(location.search);
  if (p.has('error')) { history.replaceState({}, '', redirectUri()); throw new Error('Spotify: ' + p.get('error')); }
  if (p.has('code')) {
    const saved = JSON.parse(localStorage.getItem(VK) || 'null');
    history.replaceState({}, '', redirectUri());
    if (!saved || saved.state !== p.get('state')) throw new Error('Login state mismatch, please try again.');
    localStorage.removeItem(VK);
    if (saved.clientId) store.set('l.clientId', saved.clientId);
    const data = await tokenRequest({
      grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), code_verifier: saved.verifier,
    }, saved.clientId);
    saveTokens(data);
  }
  return isLoggedIn() ? 'logged-in' : 'logged-out';
}

let inflight = null;
export async function refresh(force = false) {
  const t = readTokens();
  if (!t?.refresh_token) throw new Error('Not logged in');
  if (!force && t.expires_at > Date.now()) return t.access_token;
  inflight ||= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token })
    .then((d) => saveTokens(d, t).access_token)
    .finally(() => { inflight = null; });
  return inflight;
}
export const getToken = () => refresh(false);
