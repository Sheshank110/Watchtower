import {
  ApiErrorResponse,
  ApiResponse,
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  ORGANIZATION_HEADER_NAME,
} from '@watchtower/shared';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Array<{ field?: string; issue: string }>;

  constructor(payload: ApiErrorResponse['error']) {
    super(payload.message);
    this.name = 'ApiClientError';
    this.statusCode = payload.statusCode;
    this.code = payload.code;
    this.details = payload.details;
  }
}

function getCookieValue(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie.split(';').map((c) => c.trim());
  for (const part of parts) {
    if (part.startsWith(`${name}=`)) {
      return decodeURIComponent(part.slice(name.length + 1));
    }
  }
  return null;
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  organizationId?: string | null;
  skipRefresh?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, organizationId, skipRefresh = false } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (organizationId) {
    headers[ORGANIZATION_HEADER_NAME] = organizationId;
  }

  if (method !== 'GET') {
    const csrfToken = getCookieValue(CSRF_TOKEN_COOKIE_NAME);
    if (csrfToken) {
      headers[CSRF_HEADER_NAME] = csrfToken;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401 && !skipRefresh && !path.startsWith('/auth/')) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipRefresh: true });
    }
  }

  const json = (await response.json()) as ApiResponse<T> | ApiErrorResponse;

  if (!response.ok || !json.success) {
    const errPayload = !json.success
      ? json.error
      : {
          code: 'REQUEST_FAILED',
          message: `Request failed with status ${response.status}`,
          statusCode: response.status,
        };
    throw new ApiClientError(errPayload);
  }

  return json.data;
}

export async function apiRequestWithMeta<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  const { method = 'GET', body, organizationId, skipRefresh = false } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (organizationId) {
    headers[ORGANIZATION_HEADER_NAME] = organizationId;
  }
  if (method !== 'GET') {
    const csrfToken = getCookieValue(CSRF_TOKEN_COOKIE_NAME);
    if (csrfToken) {
      headers[CSRF_HEADER_NAME] = csrfToken;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401 && !skipRefresh && !path.startsWith('/auth/')) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiRequestWithMeta<T>(path, { ...options, skipRefresh: true });
    }
  }

  const json = (await response.json()) as ApiResponse<T> | ApiErrorResponse;
  if (!response.ok || !json.success) {
    const errPayload = !json.success
      ? json.error
      : {
          code: 'REQUEST_FAILED',
          message: `Request failed with status ${response.status}`,
          statusCode: response.status,
        };
    throw new ApiClientError(errPayload);
  }
  return json;
}
