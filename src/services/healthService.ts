import { requireSupabase } from '../lib/supabase';
import { fetchOfficialBcvRate } from '../utils/bcvRate';

export type HealthLogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface HealthLogEntry {
  id: string;
  fecha: string;
  origen: string;
  nivel: HealthLogLevel;
  mensaje: string;
  detalles: Record<string, unknown>;
  usuario_nombre: string | null;
}

export interface DiagnosticCheckResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export const APP_VERSION = 'v4.2.0 (Roles & Sandbox)';

export const healthService = {
  async listLogs(limit = 40): Promise<HealthLogEntry[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('system_health_logs')
      .select('id, fecha, origen, nivel, mensaje, detalles, usuario_nombre')
      .order('fecha', { ascending: false })
      .limit(limit)
      .returns<HealthLogEntry[]>();

    if (error) {
      throw new Error(error.message || 'No se pudieron cargar los logs del sistema.');
    }
    return data ?? [];
  },

  async logEvent(
    origen: string,
    nivel: HealthLogLevel,
    mensaje: string,
    detalles: Record<string, unknown> = {},
    user?: { id: string; name: string }
  ): Promise<void> {
    try {
      const client = requireSupabase();
      await client.from('system_health_logs').insert({
        origen,
        nivel,
        mensaje,
        detalles,
        usuario_id: user?.id ?? null,
        usuario_nombre: user?.name ?? null,
      });
    } catch (err) {
      console.warn('No se pudo escribir en system_health_logs:', err);
    }
  },

  async pingSupabase(): Promise<DiagnosticCheckResult> {
    const client = requireSupabase();
    const start = performance.now();
    const { error } = await client.from('configuracion').select('id').eq('id', 1).single();
    const latencyMs = Math.round(performance.now() - start);
    if (error) {
      return { ok: false, latencyMs, message: `Error: ${error.message}` };
    }
    return { ok: true, latencyMs, message: `Conexión activa (${latencyMs} ms)` };
  },

  async checkStorageBucket(): Promise<DiagnosticCheckResult> {
    const client = requireSupabase();
    const start = performance.now();
    const { error } = await client.storage.from('comprobantes').list('', { limit: 1 });
    const latencyMs = Math.round(performance.now() - start);
    if (error) {
      return { ok: false, latencyMs, message: `Error bucket comprobantes: ${error.message}` };
    }
    return { ok: true, latencyMs, message: `Bucket privado accesible (${latencyMs} ms)` };
  },

  async testBcvApi(): Promise<DiagnosticCheckResult> {
    const start = performance.now();
    try {
      const res = await fetchOfficialBcvRate();
      const latencyMs = Math.round(performance.now() - start);
      return {
        ok: true,
        latencyMs,
        message: `Tasa BCV recibida: Bs. ${res.rate.toFixed(2)} (${latencyMs} ms)`,
      };
    } catch (err) {
      const latencyMs = Math.round(performance.now() - start);
      return {
        ok: false,
        latencyMs,
        message: err instanceof Error ? err.message : 'Fallo consultando API BCV',
      };
    }
  },

  async testTelegramAlert(responsable: string = 'Panel Técnico KPITAL'): Promise<DiagnosticCheckResult> {
    const client = requireSupabase();
    const start = performance.now();
    try {
      const { data, error } = await client.functions.invoke('telegram-alert', {
        body: {
          tipo: 'TEST_TECNICO',
          responsable,
          nota: 'Verificación manual desde el Diagnóstico del Sistema.',
        },
      });
      const latencyMs = Math.round(performance.now() - start);
      const parsed = data as { ok?: boolean; error?: string; message_id?: number | null } | null;

      if (error || parsed?.ok === false) {
        return {
          ok: false,
          latencyMs,
          message:
            error?.message ||
            parsed?.error ||
            'Error enviando alerta de prueba a Telegram',
        };
      }

      const msgIdSuffix = parsed?.message_id ? ` · message_id: ${parsed.message_id}` : '';
      return {
        ok: true,
        latencyMs,
        message: `Alerta de prueba enviada a Telegram (${latencyMs} ms)${msgIdSuffix}`,
      };
    } catch (err) {
      const latencyMs = Math.round(performance.now() - start);
      return {
        ok: false,
        latencyMs,
        message: err instanceof Error ? err.message : 'Edge Function telegram-alert no disponible',
      };
    }
  },
};
