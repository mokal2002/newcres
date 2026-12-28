import { cookies } from "next/headers";

export type SsrUserRole = "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN";

export interface SsrSessionUser {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  role: SsrUserRole;
  avatarUrl: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  servicePinCodes?: string[];
  bio: string | null;
  businessName: string | null;
  isVerifiedProvider: boolean;
  isActive: boolean;
  isSuspended?: boolean;
  walletBalance: number | string;
  createdAt?: string | Date;
}

export interface SsrServiceCardItem {
  id: string;
  title: string;
  slug: string;
  shortDescription?: string | null;
  price: number;
  currency: string;
  durationMinutes: number;
  ratingAvg: number;
  ratingCount: number;
  featured: boolean;
  imageUrl?: string | null;
  images?: string[];
  gallery?: string[];
  city?: string | null;
  category: { name: string; slug: string };
  provider: {
    id: string;
    name: string;
    businessName: string | null;
    avatarUrl: string | null;
    isVerifiedProvider: boolean;
  };
}

export interface SsrApiResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

const SESSION_COOKIE_NAME = "crescent_session";

export function getApiInternalBaseUrl(): string {
  if (typeof window !== "undefined") {
    throw new Error("ssr-api must only be used in server-side Next.js contexts");
  }
  const configured = process.env.API_INTERNAL_URL?.trim();
  const base = configured || "http://127.0.0.1:4000";
  return base.replace(/\/+$/, "");
}

async function buildCookieHeader(): Promise<string | undefined> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME);
  if (!sessionCookie?.value) return undefined;
  return `${SESSION_COOKIE_NAME}=${sessionCookie.value}`;
}

export async function ssrApiGet<T>(
  path: string,
  options: {
    forwardSessionCookie?: boolean;
    cookieHeader?: string;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<SsrApiResponse<T>> {
  const baseUrl = getApiInternalBaseUrl();
  const normalizedPath = path.startsWith("/api/v1/")
    ? path
    : `/api/v1${path.startsWith("/") ? path : `/${path}`}`;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.cookieHeader) {
    headers.Cookie = options.cookieHeader;
  } else if (options.forwardSessionCookie) {
    const cookieHeader = await buildCookieHeader();
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
  }

  const doFetch = options.fetchImpl ?? fetch;

  try {
    const res = await doFetch(`${baseUrl}${normalizedPath}`, {
      method: "GET",
      headers,
      cache: "no-store",
    });

    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const errMsg =
        parsed &&
        typeof parsed === "object" &&
        "error" in parsed &&
        typeof (parsed as { error?: unknown }).error === "string"
          ? (parsed as { error: string }).error
          : `Request failed with status ${res.status}`;
      return {
        ok: false,
        status: res.status,
        data: null,
        error: errMsg,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed as T,
      error: null,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      data: null,
      error: "Backend API unavailable",
    };
  }
}

export async function getSsrSessionUser(options?: {
  cookieHeader?: string;
  fetchImpl?: typeof fetch;
}): Promise<SsrSessionUser | null> {
  if (!options?.cookieHeader) {
    const cookieHeader = await buildCookieHeader();
    if (!cookieHeader) {
      return null;
    }
    const res = await ssrApiGet<{ user: SsrSessionUser | null }>("/auth/me", {
      cookieHeader,
      fetchImpl: options?.fetchImpl,
    });
    if (!res.ok || !res.data?.user) {
      return null;
    }
    return res.data.user;
  }

  const res = await ssrApiGet<{ user: SsrSessionUser | null }>("/auth/me", {
    cookieHeader: options.cookieHeader,
    fetchImpl: options.fetchImpl,
  });
  if (!res.ok || !res.data?.user) {
    return null;
  }
  return res.data.user;
}
