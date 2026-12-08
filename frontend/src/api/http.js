/**
 * Real HTTP client for backend integration.
 * Calls relative /api/... URLs with credentials included.
 */

const BASE_URL = '/api';

export async function request(method, path, body = null, customHeaders = {}) {
  const url = path.startsWith('/') ? `${BASE_URL}${path}` : `${BASE_URL}/${path}`;

  const headers = {
    'Accept': 'application/json',
    ...customHeaders,
  };

  const options = {
    method: method.toUpperCase(),
    headers,
    credentials: 'include',
  };

  if (body !== null && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  try {
    const res = await fetch(url, options);

    const data = await res.json().catch(() => null);

    if (res.status === 401) {
      localStorage.removeItem('sentinelpay_session');
      const publicPaths = ['/login', '/register', '/styleguide'];
      const isAuthEndpoint =
        path === '/auth/me' ||
        path === 'auth/me' ||
        path.startsWith('/auth/login') ||
        path.startsWith('auth/login');
      if (!isAuthEndpoint && !publicPaths.includes(window.location.pathname)) {
        window.location.href = '/login';
      }
      const errPayload = data?.error || {
        code: 'UNAUTHENTICATED',
        message: data?.message || 'Unauthorized',
      };
      const err = new Error(errPayload.message);
      err.code = errPayload.code;
      err.details = errPayload.details;
      err.status = 401;
      throw err;
    }

    if (!res.ok) {
      const errPayload = data?.error || {
        code: `HTTP_${res.status}`,
        message: data?.message || res.statusText || 'Request failed',
      };
      const error = new Error(errPayload.message);
      error.code = errPayload.code;
      error.details = errPayload.details;
      error.status = res.status;
      throw error;
    }

    return data;
  } catch (err) {
    if (err.code) throw err;
    const networkError = new Error(err.message || 'Network request failed');
    networkError.code = 'NETWORK_ERROR';
    throw networkError;
  }
}
