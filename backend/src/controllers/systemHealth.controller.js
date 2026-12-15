import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase.js';
import { getBrevoAccountQuota, getBrevoAggregatedStats, getBrevoStatsByDateRange } from '../services/brevo.service.js';

function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

function normalizePriority(priority) {
  if (priority === 'P0' || priority === 'P1' || priority === 'P2') return priority;
  return 'P2';
}

function toSeverity(priority) {
  if (priority === 'P0') return 'critical';
  if (priority === 'P1') return 'medium';
  return 'low';
}

async function upsertIncident(incident) {
  const fingerprint = incident.fingerprint || sha256(`${incident.category}|${incident.title}|${incident.summary}`);

  const payload = {
    detected_at: new Date().toISOString(),
    priority: normalizePriority(incident.priority),
    severity: toSeverity(normalizePriority(incident.priority)),
    category: incident.category,
    title: incident.title,
    summary: incident.summary,
    evidence: incident.evidence || {},
    action_immediate: incident.action_immediate || null,
    action_robust: incident.action_robust || null,
    owner: incident.owner || null,
    status: 'open',
    fingerprint,
  };

  const { data, error } = await supabaseAdmin
    .from('system_health_incidents')
    .upsert(payload, { onConflict: 'fingerprint' })
    .select()
    .single();

  if (error) throw error;
  return data;
}

async function detectPaymentOrderMismatches() {
  const { data, error } = await supabaseAdmin
    .from('v_system_payment_order_mismatches')
    .select('order_id,order_status,order_created_at,payment_id,payment_status,payment_created_at')
    .limit(50);

  if (error) throw error;
  if (!data || data.length === 0) return [];

  return data.map((row) => ({
    priority: 'P0',
    category: 'payments',
    title: 'Paiement/commande incoherents',
    summary: `Paiement '${row.payment_status}' mais commande '${row.order_status}' (order_id=${row.order_id}).`,
    evidence: row,
    action_immediate: 'Verifier webhook + corriger statut commande/paiement.',
    action_robust: 'Idempotence + ledger + job de reconciliation.',
    owner: 'backend/db',
    fingerprint: sha256(`payments:mismatch:${row.order_id}:${row.payment_id}:${row.payment_status}:${row.order_status}`),
  }));
}

async function detectStuckOrders() {
  // Best-effort: orders pending older than 48h
  const sinceIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('id,status,created_at')
    .lt('created_at', sinceIso)
    .in('status', ['En attente', 'PENDING', 'pending', 'WAITING_PAYMENT', 'PROCESSING'])
    .limit(50);

  if (error) return []; // status values vary across migrations; do not hard-fail system check
  if (!data || data.length === 0) return [];

  return data.map((o) => ({
    priority: 'P1',
    category: 'orders',
    title: 'Commandes bloquees (48h+)',
    summary: `Commande en statut '${o.status}' depuis ${o.created_at} (order_id=${o.id}).`,
    evidence: o,
    action_immediate: 'Notifier vendeur + verifier workflow de paiement/livraison.',
    action_robust: 'Automatiser escalation + job de rattrapage.',
    owner: 'backend',
    fingerprint: sha256(`orders:stuck:${o.id}:${o.status}`),
  }));
}

export async function runSystemCheck(req, res, next) {
  try {
    const incidents = [];

    incidents.push(...(await detectPaymentOrderMismatches()));
    incidents.push(...(await detectStuckOrders()));

    const stored = [];
    for (const incident of incidents) {
      stored.push(await upsertIncident(incident));
    }

    res.json({
      ok: true,
      detected: incidents.length,
      stored: stored.length,
      incidents: stored,
    });
  } catch (error) {
    next(error);
  }
}

export async function listIncidents(req, res, next) {
  try {
    const limit = Math.min(Number(req.query.limit || 50), 200);
    const { data, error } = await supabaseAdmin
      .from('system_health_incidents')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    res.json({ ok: true, incidents: data || [] });
  } catch (error) {
    next(error);
  }
}

export async function ackIncident(req, res, next) {
  try {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
      .from('system_health_incidents')
      .update({ status: 'acknowledged' })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    res.json({ ok: true, incident: data });
  } catch (error) {
    next(error);
  }
}

export async function resolveIncident(req, res, next) {
  try {
    const { id } = req.params;
    const { data, error } = await supabaseAdmin
      .from('system_health_incidents')
      .update({ status: 'resolved', resolved_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    res.json({ ok: true, incident: data });
  } catch (error) {
    next(error);
  }
}

async function countEmailLogs(sinceIso, status, untilIso = null) {
  let query = supabaseAdmin
    .from('email_logs')
    .select('id', { count: 'exact', head: true })
    .eq('status', status)
    .gte('created_at', sinceIso);

  if (untilIso) {
    query = query.lte('created_at', untilIso);
  }

  const { count, error } = await query;

  if (error) {
    console.warn('[SystemHealth] email_logs count warning:', error.message);
    return 0;
  }
  return count || 0;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const EMAIL_CATEGORIES = [
  { key: 'security_otp', label: 'Sécurité & OTP' },
  { key: 'orders_invoices', label: 'Commandes & Factures' },
  { key: 'newsletter', label: 'Newsletter' },
  { key: 'vendors', label: 'Vendeurs & Vérification' },
  { key: 'disputes', label: 'Litiges' }
];

async function getEmailCategoryBreakdown(sinceIso, untilIso = null) {
  let query = supabaseAdmin
    .from('email_logs')
    .select('category, status')
    .gte('created_at', sinceIso)
    .limit(5000);

  if (untilIso) {
    query = query.lte('created_at', untilIso);
  }

  const { data, error } = await query;
  if (error) {
    console.warn('[SystemHealth] email_logs category warning:', error.message);
  }

  const map = new Map(EMAIL_CATEGORIES.map((c) => [c.key, { ...c, sent: 0, failed: 0 }]));
  for (const row of (data || [])) {
    const key = map.has(row.category) ? row.category : null;
    if (!key) continue;
    const entry = map.get(key);
    if (row.status === 'failed') entry.failed += 1;
    else entry.sent += 1;
  }
  return Array.from(map.values());
}

export async function getEmailHealth(req, res, next) {
  try {
    const rawStart = String(req.query?.startDate || '').trim();
    const rawEnd = String(req.query?.endDate || '').trim();
    const hasCustomRange = DATE_RE.test(rawStart) && DATE_RE.test(rawEnd) && rawStart <= rawEnd;

    const now = new Date();
    const startOfTodayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const last7dIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const last30dIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const rangeStartIso = hasCustomRange ? `${rawStart}T00:00:00.000Z` : null;
    const rangeEndIso = hasCustomRange ? `${rawEnd}T23:59:59.999Z` : null;

    const [
      brevo,
      brevoStats,
      todaySent,
      todayFailed,
      weekSent,
      weekFailed,
      monthSent,
      monthFailed,
      rangeBrevo,
      rangeLocalSent,
      rangeLocalFailed,
      categories
    ] = await Promise.all([
      getBrevoAccountQuota(),
      getBrevoAggregatedStats(),
      countEmailLogs(startOfTodayUtc, 'sent'),
      countEmailLogs(startOfTodayUtc, 'failed'),
      countEmailLogs(last7dIso, 'sent'),
      countEmailLogs(last7dIso, 'failed'),
      countEmailLogs(last30dIso, 'sent'),
      countEmailLogs(last30dIso, 'failed'),
      hasCustomRange ? getBrevoStatsByDateRange(rawStart, rawEnd) : Promise.resolve(null),
      hasCustomRange ? countEmailLogs(rangeStartIso, 'sent', rangeEndIso) : Promise.resolve(0),
      hasCustomRange ? countEmailLogs(rangeStartIso, 'failed', rangeEndIso) : Promise.resolve(0),
      getEmailCategoryBreakdown(hasCustomRange ? rangeStartIso : last30dIso, hasCustomRange ? rangeEndIso : null)
    ]);

    const mergedToday = {
      sent: brevoStats?.available ? Math.max(brevoStats.today.sent, todaySent) : todaySent,
      failed: brevoStats?.available ? Math.max(brevoStats.today.failed, todayFailed) : todayFailed
    };
    const merged7d = {
      sent: brevoStats?.available ? Math.max(brevoStats.last7d.sent, weekSent) : weekSent,
      failed: brevoStats?.available ? Math.max(brevoStats.last7d.failed, weekFailed) : weekFailed
    };
    const merged30d = {
      sent: brevoStats?.available ? Math.max(brevoStats.last30d.sent, monthSent) : monthSent,
      failed: brevoStats?.available ? Math.max(brevoStats.last30d.failed, monthFailed) : monthFailed
    };

    const selectedPeriod = hasCustomRange
      ? {
          startDate: rawStart,
          endDate: rawEnd,
          sent: rangeBrevo?.available ? Math.max(rangeBrevo.sent, rangeLocalSent) : rangeLocalSent,
          failed: rangeBrevo?.available ? Math.max(rangeBrevo.failed, rangeLocalFailed) : rangeLocalFailed
        }
      : null;

    let usagePercent = null;
    let estimatedTotal = null;
    let alertLevel = 'unknown';

    if (brevo.available && typeof brevo.creditsRemaining === 'number') {
      const remaining = Math.max(0, brevo.creditsRemaining);
      const isFreePlan = String(brevo.planType || '').toLowerCase() === 'free';
      estimatedTotal = isFreePlan ? 300 : (mergedToday.sent + remaining);
      usagePercent = estimatedTotal > 0
        ? Math.min(100, Math.round(((estimatedTotal - remaining) / estimatedTotal) * 100))
        : 0;

      if (usagePercent >= 90 || remaining === 0) {
        alertLevel = 'critical';
      } else if (usagePercent >= 80 || mergedToday.failed > 0) {
        alertLevel = 'warning';
      } else {
        alertLevel = 'normal';
      }
    } else if (mergedToday.failed > 0) {
      alertLevel = 'warning';
    }

    res.json({
      ok: true,
      brevo,
      counts: {
        today: mergedToday,
        last7d: merged7d,
        last30d: merged30d
      },
      selectedPeriod,
      categories,
      quota: {
        estimatedTotal,
        usagePercent,
        alertLevel
      }
    });
  } catch (error) {
    next(error);
  }
}

