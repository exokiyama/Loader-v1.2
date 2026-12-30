import type { AuthUser, BotSession, LogEntry } from '../types';

type AuthListener = (user: AuthUser | null) => void;

class ApiClient {
  private currentUser: AuthUser | null = null;
  private csrfToken: string | null = null;
  private listeners = new Set<AuthListener>();

  private notify() {
    for (const listener of this.listeners) {
      try {
        listener(this.currentUser);
      } catch (err) {
        console.error('[API Auth Listener Error]:', err);
      }
    }
  }

  private setSessionState(user: AuthUser | null, csrfToken: string | null) {
    this.currentUser = user;
    this.csrfToken = csrfToken;
    // Remove legacy untrusted localStorage cache if it exists
    try {
      localStorage.removeItem('nexus_wa_user');
    } catch {
      // Ignore storage errors
    }
    this.notify();
  }

  private async request<T = any>(
    url: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; skipAuthReset?: boolean } = {}
  ): Promise<{ ok: boolean; status: number; data: T | null; error: string | null }> {
    const method = options.method || 'GET';
    const headers: Record<string, string> = {};

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (method !== 'GET' && this.csrfToken) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }

    try {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
      });

      const data = await res.json().catch(() => null);

      if (res.status === 401 && !options.skipAuthReset) {
        this.setSessionState(null, null);
      }

      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          data,
          error: (data && typeof data.error === 'string' && data.error) || `Request failed (${res.status})`
        };
      }

      return { ok: true, status: res.status, data, error: null };
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: err?.message || 'Network error occurred.'
      };
    }
  }

  public auth = {
    getUser: () => this.currentUser,

    onAuthStateChange: (listener: AuthListener) => {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    },

    checkSession: async (): Promise<AuthUser | null> => {
      const res = await this.request<{ success: boolean; user: AuthUser; csrfToken: string }>('/api/auth/me', {
        method: 'GET',
        skipAuthReset: true
      });
      if (res.ok && res.data?.user && res.data?.csrfToken) {
        this.setSessionState(res.data.user, res.data.csrfToken);
        return res.data.user;
      }
      this.setSessionState(null, null);
      return null;
    },

    signIn: async (emailOrUsername: string, password: string): Promise<{ user: AuthUser | null; error: string | null }> => {
      const res = await this.request<{ success: boolean; user: AuthUser; csrfToken: string }>('/api/auth/login', {
        method: 'POST',
        body: { emailOrUsername, password },
        skipAuthReset: true
      });
      if (!res.ok || !res.data?.user || !res.data?.csrfToken) {
        return { user: null, error: res.error || 'Invalid credentials.' };
      }
      this.setSessionState(res.data.user, res.data.csrfToken);
      return { user: res.data.user, error: null };
    },

    signUp: async (username: string, email: string, password: string): Promise<{ user: AuthUser | null; error: string | null }> => {
      const res = await this.request<{ success: boolean; user: AuthUser; csrfToken: string }>('/api/auth/register', {
        method: 'POST',
        body: { username, email, password },
        skipAuthReset: true
      });
      if (!res.ok || !res.data?.user || !res.data?.csrfToken) {
        return { user: null, error: res.error || 'Registration failed.' };
      }
      this.setSessionState(res.data.user, res.data.csrfToken);
      return { user: res.data.user, error: null };
    },

    signOut: async (): Promise<void> => {
      if (this.csrfToken) {
        await this.request('/api/auth/logout', { method: 'POST', skipAuthReset: true });
      }
      this.setSessionState(null, null);
    }
  };

  public sessions = {
    list: async (): Promise<{ data: BotSession[]; error: string | null }> => {
      const res = await this.request<{ success: boolean; sessions: BotSession[] }>('/api/supabase/sessions');
      if (!res.ok || !res.data) {
        return { data: [], error: res.error };
      }
      return { data: res.data.sessions || [], error: null };
    },

    create: async (session: Partial<BotSession> & { id: string; name: string }): Promise<{ data: BotSession | null; error: string | null }> => {
      const res = await this.request<{ success: boolean; session: BotSession }>('/api/supabase/sessions/create', {
        method: 'POST',
        body: { session }
      });
      if (!res.ok || !res.data?.session) {
        return { data: null, error: res.error };
      }
      return { data: res.data.session, error: null };
    },

    update: async (sessionId: string, fields: Partial<BotSession>): Promise<{ error: string | null }> => {
      const res = await this.request('/api/supabase/sessions/update', {
        method: 'POST',
        body: { sessionId, fields }
      });
      return { error: res.error };
    },

    remove: async (sessionId: string): Promise<{ error: string | null }> => {
      const res = await this.request('/api/supabase/sessions/delete', {
        method: 'POST',
        body: { sessionId }
      });
      return { error: res.error };
    },

    start: async (sessionId: string, phoneNumberToPair?: string): Promise<{ error: string | null }> => {
      const res = await this.request('/api/sessions/start', {
        method: 'POST',
        body: { sessionId, phoneNumberToPair }
      });
      return { error: res.error };
    },

    stop: async (sessionId: string): Promise<{ error: string | null }> => {
      const res = await this.request('/api/sessions/stop', {
        method: 'POST',
        body: { sessionId }
      });
      return { error: res.error };
    },

    wipe: async (sessionId: string): Promise<{ error: string | null }> => {
      const res = await this.request('/api/sessions/wipe', {
        method: 'POST',
        body: { sessionId }
      });
      return { error: res.error };
    },

    logs: async (sessionId: string): Promise<{ data: LogEntry[]; error: string | null }> => {
      const res = await this.request<{ success: boolean; logs: LogEntry[] }>(
        `/api/supabase/sessions/${encodeURIComponent(sessionId)}/logs`
      );
      if (!res.ok || !res.data) {
        return { data: [], error: res.error };
      }
      return { data: res.data.logs || [], error: null };
    }
  };

  public templates = {
    list: async (): Promise<{ data: Record<string, string> | null; error: string | null }> => {
      const res = await this.request<{ success: boolean; templates: Record<string, string> }>('/api/templates');
      if (!res.ok || !res.data?.templates) {
        return { data: null, error: res.error };
      }
      return { data: res.data.templates, error: null };
    },

    upload: async (fileName: string, content: string): Promise<{ error: string | null }> => {
      const res = await this.request('/api/templates/upload', {
        method: 'POST',
        body: { fileName, content }
      });
      return { error: res.error };
    },

    listForSession: async (
      sessionId: string
    ): Promise<{
      data: { templates: Record<string, string>; customized: Record<string, boolean> } | null;
      error: string | null;
    }> => {
      const res = await this.request<{
        success: boolean;
        templates: Record<string, string>;
        customized: Record<string, boolean>;
      }>(`/api/sessions/${encodeURIComponent(sessionId)}/templates`);
      if (!res.ok || !res.data?.templates) {
        return { data: null, error: res.error };
      }
      return {
        data: {
          templates: res.data.templates,
          customized: res.data.customized || {}
        },
        error: null
      };
    },

    uploadForSession: async (
      sessionId: string,
      fileName: string,
      content: string
    ): Promise<{ content: string | null; error: string | null }> => {
      const res = await this.request<{
        success: boolean;
        content: string;
        customized: boolean;
      }>(`/api/sessions/${encodeURIComponent(sessionId)}/templates/upload`, {
        method: 'POST',
        body: { fileName, content }
      });
      if (!res.ok) {
        return { content: null, error: res.error };
      }
      return { content: typeof res.data?.content === 'string' ? res.data.content : content, error: null };
    },

    removeForSession: async (
      sessionId: string,
      fileName: string
    ): Promise<{ content: string | null; error: string | null }> => {
      const res = await this.request<{
        success: boolean;
        content: string;
        customized: boolean;
        restoredDefault: boolean;
      }>(`/api/sessions/${encodeURIComponent(sessionId)}/templates/delete`, {
        method: 'POST',
        body: { fileName }
      });
      if (!res.ok) {
        return { content: null, error: res.error };
      }
      return { content: typeof res.data?.content === 'string' ? res.data.content : '', error: null };
    }
  };
}

export const api = new ApiClient();
