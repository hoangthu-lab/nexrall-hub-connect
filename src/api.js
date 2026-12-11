let unauthorizedHandler = null;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function onUnauthorized(fn) {
  unauthorizedHandler = fn;
}

export async function request(path, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const headers = { ...(opts.headers || {}) };
  if (!isForm && opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch('/api' + path, { credentials: 'same-origin', ...opts, headers });
  } catch (e) {
    throw new ApiError('Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng.', 0);
  }
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) {
    data = await res.json().catch(() => ({}));
  } else {
    data = await res.text();
  }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (unauthorizedHandler) unauthorizedHandler();
  }
  if (!res.ok) {
    const msg = data && typeof data === 'object' && data.error ? data.error : 'Đã có lỗi xảy ra (' + res.status + ')';
    throw new ApiError(msg, res.status);
  }
  return data;
}

export const get = (path) => request(path);
export const post = (path, body) => request(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
export const patch = (path, body) => request(path, { method: 'PATCH', body: JSON.stringify(body || {}) });
export const put = (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body || {}) });
export const del = (path) => request(path, { method: 'DELETE' });

export async function uploadFiles(files) {
  const fd = new FormData();
  Array.from(files).forEach((f) => fd.append('files', f));
  return request('/upload', { method: 'POST', body: fd });
}

export function fileUrl(key, name) {
  if (!key) return '';
  let url = '/api/file?key=' + encodeURIComponent(key);
  if (name) url += '&name=' + encodeURIComponent(name) + '&download=1';
  return url;
}
