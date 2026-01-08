// Phase 2 (P2-UR-1): login-gated upload via bearer token sessions.
// Token is obtained via `POST /v1/auth/login` and sent as `Authorization: Bearer <token>`.
export const AUTH_TOKEN_STORAGE_KEY = "vedio.authToken.v1";

export function bearerToken(token: string): string {
  return `Bearer ${token}`;
}

function normalizeToken(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function getStoredAuthToken(): string | null {
  if (typeof window === "undefined") return null;

  try {
    const local = normalizeToken(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY));
    if (local) return local;
  } catch {
    // ignore
  }

  try {
    const session = normalizeToken(
      sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY),
    );
    if (session) return session;
  } catch {
    // ignore
  }

  return null;
}

export function storeAuthToken(token: string, remember: boolean): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeToken(token);
  if (!normalized) {
    clearStoredAuthToken();
    return;
  }

  try {
    if (remember) {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, normalized);
      try {
        sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      } catch {
        // ignore
      }
      window.dispatchEvent(new Event("vedio:auth-token-changed"));
      return;
    }

    sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, normalized);
    try {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event("vedio:auth-token-changed"));
  } catch {
    // ignore
  }
}

export function clearStoredAuthToken(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new Event("vedio:auth-token-changed"));
  } catch {
    // ignore
  }
}
