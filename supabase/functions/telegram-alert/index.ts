// Supabase Edge Function: telegram-alert
// Envía alertas operativas mediante Telegram Bot API (parse_mode: HTML).
// Secretos requeridos (configurados exclusivamente con `supabase secrets set`):
//   - TELEGRAM_BOT_TOKEN
//   - TELEGRAM_CHAT_ID

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type TelegramEventType =
  | 'MOVIMIENTO'
  | 'TRASLADO'
  | 'ANULACION'
  | 'ARQUEO'
  | 'TEST_TECNICO';

interface ArqueoItemSummary {
  casilla_nombre: string;
  simbolo: string;
  moneda_codigo: string;
  expected: number;
  counted: number;
  difference: number;
  status: string;
  adjustmentFolio?: string;
}

interface MovimientoPayload {
  tipo: 'MOVIMIENTO';
  direccion: 'ENTRADA' | 'SALIDA';
  folio?: string;
  monto: number;
  moneda_codigo: string;
  simbolo?: string;
  casilla_nombre: string;
  categoria: string;
  tercero: string;
  nota?: string;
  responsable: string;
}

interface TrasladoPayload {
  tipo: 'TRASLADO';
  referencia?: string;
  monto_origen: number;
  moneda_origen: string;
  simbolo_origen?: string;
  casilla_origen_nombre: string;
  monto_destino: number;
  moneda_destino: string;
  simbolo_destino?: string;
  casilla_destino_nombre: string;
  tasa?: number;
  tasa_base_codigo?: string;
  tasa_quote_codigo?: string;
  nota?: string;
  responsable: string;
}

interface AnulacionPayload {
  tipo: 'ANULACION';
  codigo_movimiento: string;
  direccion?: 'ENTRADA' | 'SALIDA';
  monto: number;
  moneda_codigo: string;
  simbolo?: string;
  casilla_nombre?: string;
  motivo: string;
  administrador: string;
}

interface ArqueoPayload {
  tipo: 'ARQUEO';
  codigo_arqueo: string;
  responsable: string;
  estado: 'CUADRADO' | 'SOBRANTE' | 'FALTANTE' | 'MIXTO';
  total_esperado_usd: number;
  total_contado_usd: number;
  diferencia_usd: number;
  ajustes_count?: number;
  resumen_casillas?: ArqueoItemSummary[];
}

interface TestTecnicoPayload {
  tipo: 'TEST_TECNICO';
  responsable?: string;
  nota?: string;
}

type TelegramAlertPayload =
  | MovimientoPayload
  | TrasladoPayload
  | AnulacionPayload
  | ArqueoPayload
  | TestTecnicoPayload;

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmt(amount: number, currencyCode: string, customSymbol?: string): string {
  const num = Number(amount || 0).toFixed(2);
  const symbol =
    customSymbol ||
    (currencyCode === 'VES'
      ? 'Bs.'
      : currencyCode === 'EUR'
      ? '€'
      : currencyCode === 'COP'
      ? 'COP $'
      : '$');
  const needsSpace = symbol.length > 1 && !symbol.endsWith(' ');
  return `${symbol}${needsSpace ? ' ' : ''}${num}`;
}

function arqueoStatusLabel(estado: ArqueoPayload['estado']): string {
  switch (estado) {
    case 'CUADRADO':
      return '✅ Cuadrado';
    case 'SOBRANTE':
      return '🟢 Sobrante';
    case 'FALTANTE':
      return '🔴 Faltante';
    case 'MIXTO':
      return '🟠 Mixto (Descuadres)';
    default:
      return escapeHtml(estado);
  }
}

function buildMessage(payload: TelegramAlertPayload): string {
  switch (payload.tipo) {
    case 'MOVIMIENTO': {
      const isIn = payload.direccion === 'ENTRADA';
      const header = isIn ? '🟢 <b>ENTRADA</b>' : '🔴 <b>SALIDA</b>';
      const folioText = payload.folio ? ` · <code>${escapeHtml(payload.folio)}</code>` : '';
      const lines = [
        `${header}${folioText}`,
        `<b>Monto:</b> ${escapeHtml(fmt(payload.monto, payload.moneda_codigo, payload.simbolo))} (${escapeHtml(payload.casilla_nombre)})`,
        `<b>Categoría:</b> ${escapeHtml(payload.categoria)}`,
        `<b>Tercero:</b> ${escapeHtml(payload.tercero)}`,
      ];
      if (payload.nota && payload.nota.trim().length > 0) {
        lines.push(`<b>Nota:</b> ${escapeHtml(payload.nota.trim())}`);
      }
      lines.push(`<b>Responsable:</b> ${escapeHtml(payload.responsable)}`);
      return lines.join('\n');
    }

    case 'TRASLADO': {
      const refText = payload.referencia ? ` · <code>${escapeHtml(payload.referencia)}</code>` : '';
      const lines = [
        `⇄ <b>CANJE / TRASLADO</b>${refText}`,
        `${escapeHtml(fmt(payload.monto_origen, payload.moneda_origen, payload.simbolo_origen))} (${escapeHtml(payload.casilla_origen_nombre)}) → ${escapeHtml(fmt(payload.monto_destino, payload.moneda_destino, payload.simbolo_destino))} (${escapeHtml(payload.casilla_destino_nombre)})`,
      ];
      if (payload.moneda_origen !== payload.moneda_destino && payload.tasa && payload.tasa > 0) {
        const baseCode = payload.tasa_base_codigo || (
          payload.moneda_origen === 'USD' || payload.moneda_destino === 'USD'
            ? 'USD'
            : payload.moneda_origen
        );
        const quoteCode = payload.tasa_quote_codigo || (
          baseCode === payload.moneda_origen ? payload.moneda_destino : payload.moneda_origen
        );
        const formatted = Number(payload.tasa).toFixed(
          Math.abs(Number(payload.tasa) - Math.round(Number(payload.tasa) * 100) / 100) >= 0.0001
            ? 4
            : 2
        ).replace('.', ',');
        lines.push(
          `<b>Tasa:</b> 1 ${escapeHtml(baseCode)} = ${escapeHtml(formatted)} ${escapeHtml(quoteCode)}`
        );
      }
      if (payload.nota && payload.nota.trim().length > 0) {
        lines.push(`<b>Nota:</b> ${escapeHtml(payload.nota.trim())}`);
      }
      lines.push(`<b>Responsable:</b> ${escapeHtml(payload.responsable)}`);
      return lines.join('\n');
    }

    case 'ANULACION': {
      const dirLabel = payload.direccion
        ? ` (${payload.direccion === 'ENTRADA' ? 'Entrada' : 'Salida'})`
        : '';
      const casillaText = payload.casilla_nombre ? ` · ${escapeHtml(payload.casilla_nombre)}` : '';
      const lines = [
        `⚠️ <b>MOVIMIENTO ANULADO</b>`,
        `<b>Código:</b> <code>${escapeHtml(payload.codigo_movimiento)}</code>${escapeHtml(dirLabel)}`,
        `<b>Monto original:</b> ${escapeHtml(fmt(payload.monto, payload.moneda_codigo, payload.simbolo))}${casillaText}`,
        `<b>Motivo:</b> ${escapeHtml(payload.motivo)}`,
        `<b>Anulado por:</b> ${escapeHtml(payload.administrador)}`,
      ];
      return lines.join('\n');
    }

    case 'ARQUEO': {
      const diff = Number(payload.diferencia_usd || 0);
      const diffSign = diff > 0 ? '+' : '';
      const lines = [
        `⚖️ <b>ARQUEO CERRADO</b> · <code>${escapeHtml(payload.codigo_arqueo)}</code>`,
        `<b>Estado:</b> ${arqueoStatusLabel(payload.estado)}`,
        `<b>Responsable:</b> ${escapeHtml(payload.responsable)}`,
        `<b>Esperado (USD eq.):</b> ${escapeHtml(fmt(payload.total_esperado_usd, 'USD', '$'))}`,
        `<b>Contado (USD eq.):</b> ${escapeHtml(fmt(payload.total_contado_usd, 'USD', '$'))}`,
        `<b>Diferencia:</b> ${diffSign}${escapeHtml(fmt(diff, 'USD', '$'))}`,
      ];

      if (Array.isArray(payload.resumen_casillas) && payload.resumen_casillas.length > 0) {
        lines.push('');
        lines.push('<b>Detalle por casilla:</b>');
        for (const m of payload.resumen_casillas) {
          const s = Number(m.difference) > 0 ? '+' : '';
          const adj = m.adjustmentFolio
            ? ` · Ajuste <code>${escapeHtml(m.adjustmentFolio)}</code>`
            : '';
          lines.push(
            `• ${escapeHtml(m.casilla_nombre)}: ${escapeHtml(fmt(m.counted, m.moneda_codigo, m.simbolo))} (Dif: ${s}${escapeHtml(fmt(m.difference, m.moneda_codigo, m.simbolo))})${adj}`
          );
        }
      }

      if (typeof payload.ajustes_count === 'number' && payload.ajustes_count > 0) {
        lines.push(
          `\n<i>${payload.ajustes_count === 1 ? 'Se generó 1 ajuste automático.' : `Se generaron ${payload.ajustes_count} ajustes automáticos.`}</i>`
        );
      }

      return lines.join('\n');
    }

    case 'TEST_TECNICO': {
      const lines = [
        `🛠️ <b>[PRUEBA TÉCNICA]</b>`,
        `Conectividad verificada con <b>KPITAL Telegram Bot API</b>.`,
        `<b>Enviado por:</b> ${escapeHtml(payload.responsable || 'Panel Técnico KPITAL')}`,
        `<b>Fecha:</b> ${escapeHtml(new Date().toISOString())}`,
      ];
      if (payload.nota && payload.nota.trim().length > 0) {
        lines.push(`<b>Nota:</b> ${escapeHtml(payload.nota.trim())}`);
      }
      return lines.join('\n');
    }
  }
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Método no permitido' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
    const chatId = Deno.env.get('TELEGRAM_CHAT_ID');

    if (!token || !chatId) {
      console.warn('Faltan secretos TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID en Edge Function.');
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Secretos de Telegram no configurados en la Edge Function.',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const body = (await req.json()) as Partial<TelegramAlertPayload>;
    const validTypes: TelegramEventType[] = [
      'MOVIMIENTO',
      'TRASLADO',
      'ANULACION',
      'ARQUEO',
      'TEST_TECNICO',
    ];

    if (!body.tipo || !validTypes.includes(body.tipo)) {
      return new Response(
        JSON.stringify({ ok: false, error: `Tipo de evento inválido: ${String(body.tipo)}` }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const text = buildMessage(body as TelegramAlertPayload);
    const url = `https://api.telegram.org/bot${token}/sendMessage`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    } | null;

    if (!res.ok || !data?.ok) {
      const description = data?.description || `HTTP ${res.status}`;
      console.error('Telegram Bot API devolvió error:', res.status, description);
      return new Response(
        JSON.stringify({ ok: false, status: res.status, error: `Telegram API: ${description}` }),
        {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        event: body.tipo,
        message_id: data.result?.message_id ?? null,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    console.error('Error en telegram-alert:', err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : 'Error interno al enviar alerta a Telegram',
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
