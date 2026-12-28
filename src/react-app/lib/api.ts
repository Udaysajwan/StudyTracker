import type { ApiErrorBody } from "../../shared/types";
import { getIdToken } from "./firebase";

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  requireAuth?: boolean;
}

async function parseErrorBody(response: Response): Promise<ApiErrorBody> {
  try {
    const data = (await response.json()) as Partial<ApiErrorBody>;
    if (data && typeof data.error === "string") {
      return {
        error: data.error,
        code: typeof data.code === "string" ? data.code : undefined,
        details: data.details,
      };
    }
  } catch {
    // non-JSON error body
  }
  return {
    error: response.statusText || `HTTP ${response.status}`,
  };
}

async function sendAuthenticatedRequest(
  path: string,
  options: ApiRequestOptions,
  forceRefreshToken: boolean,
): Promise<Response> {
  const { body, headers: customHeaders, requireAuth = true, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (requireAuth) {
    const token = await getIdToken(forceRefreshToken);
    if (!token) {
      throw new ApiError("Authentication required", 401, "MISSING_TOKEN");
    }
    headers.set("Authorization", `Bearer ${token}`);
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (typeof body === "string" || body instanceof FormData || body instanceof Blob) {
      serializedBody = body;
    } else {
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      serializedBody = JSON.stringify(body);
    }
  }

  return fetch(path, {
    ...rest,
    headers,
    body: serializedBody,
  });
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  let response = await sendAuthenticatedRequest(path, options, false);

  if (response.status === 401 && (options.requireAuth ?? true)) {
    const refreshedToken = await getIdToken(true);
    if (refreshedToken) {
      response = await sendAuthenticatedRequest(path, options, true);
    }
  }

  if (!response.ok) {
    const errBody = await parseErrorBody(response);
    throw new ApiError(errBody.error, response.status, errBody.code, errBody.details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function apiDownload(
  path: string,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<Response> {
  const requestOptions: ApiRequestOptions = { ...options, method: "GET" };
  let response = await sendAuthenticatedRequest(path, requestOptions, false);

  if (response.status === 401 && (requestOptions.requireAuth ?? true)) {
    const refreshedToken = await getIdToken(true);
    if (refreshedToken) {
      response = await sendAuthenticatedRequest(path, requestOptions, true);
    }
  }

  if (!response.ok) {
    const errBody = await parseErrorBody(response);
    throw new ApiError(errBody.error, response.status, errBody.code, errBody.details);
  }

  return response;
}

export function apiGet<T>(path: string, options: Omit<ApiRequestOptions, "method"> = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "GET" });
}

export function apiPost<T>(
  path: string,
  body?: unknown,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "POST", body });
}

export function apiPut<T>(
  path: string,
  body?: unknown,
  options: Omit<ApiRequestOptions, "method" | "body"> = {},
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "PUT", body });
}

export function apiDelete<T>(
  path: string,
  options: Omit<ApiRequestOptions, "method"> = {},
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "DELETE" });
}
