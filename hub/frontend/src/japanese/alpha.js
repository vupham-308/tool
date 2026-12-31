import { words, clipPath } from './practice33.js';
import { authFetch } from '../shared/auth.js';

export async function synthesizeAlpha(lines, signal) {
  const request=import.meta.env.DEV?fetch:authFetch;
  const response = await request('api/alpha', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(lines),
    signal,
  });
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('audio/wav')) {
    throw new Error('Chưa tải được giọng Alpha.');
  }
  return { audio: await response.blob(), timing: JSON.parse(response.headers.get('X-Alpha-Timing')) };
}

let active;
export async function speak(text, volume = 1) {
  if (!text || volume <= 0) return;
  active?.abort.abort();
  active?.player.pause();
  const current = { abort: new AbortController(), player: new Audio() };
  active = current;
  current.player.volume = Math.min(1, volume);
  let localUrl;
  try {
    const word = words.find(word => word.reading === text || word.word === text);
    if (word) {
      current.player.src = clipPath(word);
    } else {
      const { audio } = await synthesizeAlpha([text], current.abort.signal);
      if (active !== current) return;
      localUrl = URL.createObjectURL(audio);
      current.player.src = localUrl;
    }
    current.player.addEventListener('ended', () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
      if (active === current) active = undefined;
    }, { once: true });
    current.abort.signal.addEventListener('abort', () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
    }, { once: true });
    await current.player.play();
  } catch (error) {
    if (localUrl) URL.revokeObjectURL(localUrl);
    if (error.name !== 'AbortError') window.dispatchEvent(new Event('jp-alpha-error'));
  }
}

export const canSpeak = () => typeof Audio !== 'undefined';
