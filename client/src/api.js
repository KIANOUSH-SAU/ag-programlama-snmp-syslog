import { useEffect, useState } from 'react';

export async function requestJson(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Sunucuya bağlanılamadı.');
  }

  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    throw new Error(body?.error ?? 'API yanıt vermiyor. Node.js sunucusunun çalıştığını kontrol et.');
  }
  return body;
}

export function usePolling(path) {
  const [result, setResult] = useState({ path: null, data: null, error: null });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let timer;

    async function load() {
      try {
        const data = await requestJson(path, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ path, data, error: null });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult(previous => ({
            path,
            data: previous.path === path ? previous.data : null,
            error: error.message,
          }));
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 5000);
      }
    }

    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, revision]);

  return {
    data: result.path === path ? result.data : null,
    error: result.path === path ? result.error : null,
    refresh: () => setRevision(value => value + 1),
  };
}
