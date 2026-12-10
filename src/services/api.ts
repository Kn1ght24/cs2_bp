export async function apiRequest<T>(
  url: string,
  options: RequestInit & { csrfToken?: string } = {}
): Promise<T> {
  const { csrfToken, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders || {});

  if (rest.method && rest.method !== 'GET' && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }
  if (rest.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    credentials: 'same-origin',
    ...rest,
    headers
  });

  const data = (await res.json().catch(() => ({
    ok: false,
    message: '服务响应异常'
  }))) as { ok?: boolean; message?: string };

  if (!res.ok) {
    throw new Error(data.message || `请求失败 (${res.status})`);
  }

  return data as T;
}
