import 'server-only';

import { createAdminClient } from '@/utils/supabase/admin';
import { createMaternalNotification } from '@/utils/notifications';
import { dispatchSmsEvent } from '@/utils/sms/events';
import { localDate } from '@/utils/calendar';
import { HIGH_RISK_REFERENCES, LOW_RISK_REFERENCES } from '@/utils/tips/references';
import {
  adviceSlug,
  autoTipEventKey,
  pregnancyMonth,
  resolveAdviceLabel,
  tipNoticeText,
  tipSmsText,
  tipTitle,
} from '@/utils/tips/autoTips';

export type AutoTipTotals = {
  total: number;
  submitted: number;
  failed: number;
  invalid: number;
  blocked: number;
  pending: number;
};

export type AutoTipResult = {
  month: number | null;
  sms: AutoTipTotals;
  notices: number;
  skipped: string[];
};

const ZERO: AutoTipTotals = { total: 0, submitted: 0, failed: 0, invalid: 0, blocked: 0, pending: 0 };

function skip(month: number | null, reason: string): AutoTipResult {
  return { month, sms: { ...ZERO }, notices: 0, skipped: [reason] };
}

/* Queue and send the current month's risk tip(s) for one mother. Idempotent per month. */
export async function sendCurrentMonthTips(motherId: string, actorId: string | null): Promise<AutoTipResult> {
  const admin = createAdminClient();
  const { data: mother } = await admin
    .from('pregnant_mothers')
    .select('id,lmp,risk_level')
    .eq('id', motherId)
    .maybeSingle();
  if (!mother) return skip(null, 'missing-mother');

  const month = pregnancyMonth(mother.lmp);
  if (!month) return skip(null, 'no-month');

  // A sent manual broadcast for this month wins; never double-send the month.
  const period = localDate().slice(0, 7);
  const { data: covered } = await admin
    .from('tip_broadcast_recipients')
    .select('broadcast_id,tip_broadcasts!inner(month,period,status)')
    .eq('pregnant_mother_id', motherId)
    .eq('tip_broadcasts.month', month)
    .eq('tip_broadcasts.period', period)
    .eq('tip_broadcasts.status', 'sent')
    .limit(1);
  if (covered?.length) return skip(month, 'manual-sent');

  const high = mother.risk_level === 'high';
  const jobs: { slug: string; content: string; refs?: string[] }[] = [];
  let lowTipId: string | null = null;
  if (high) {
    const { data: links } = await admin
      .from('pregnant_mother_indicators')
      .select('risk_indicators(label,indicator_type)')
      .eq('pregnant_mother_id', motherId);
    const labels = new Set<string>();
    for (const link of links ?? []) {
      const ref = link.risk_indicators as { label?: string; indicator_type?: string } | { label?: string; indicator_type?: string }[] | null;
      const row = Array.isArray(ref) ? ref[0] : ref;
      labels.add(resolveAdviceLabel(row?.label, row?.indicator_type));
    }
    if (labels.size === 0) labels.add(resolveAdviceLabel(null));
    for (const label of labels) {
      const { data: row } = await admin
        .from('indicator_monthly_advice')
        .select('id,content')
        .eq('indicator_label', label)
        .eq('month', month)
        .maybeSingle();
      if (!row?.content) continue;
      let refs: string[] | undefined;
      try {
        const { data: linked } = await admin
          .from('high_advice_reference_links')
          .select('tip_references!inner(position,citation)')
          .eq('advice_id', row.id);
        const cites = (linked ?? []).map((entry) => {
          const ref = (entry as {
            tip_references: { position: number; citation: string } | { position: number; citation: string }[];
          }).tip_references;
          return Array.isArray(ref) ? ref[0] : ref;
        }).filter((ref) => ref !== undefined);
        if (cites.length) refs = cites.sort((a, b) => a.position - b.position).map((cite) => cite.citation);
      } catch {
        /* Pre-migration fallback to the full pool. */
      }
      jobs.push({ slug: adviceSlug(label), content: row.content as string, refs });
    }
    if (jobs.length === 0) return skip(month, 'no-content');
  } else {
    const { data: template } = await admin
      .from('monthly_tips')
      .select('id,content')
      .eq('month', month)
      .eq('risk_level', 'low')
      .maybeSingle();
    if (!template?.content) return skip(month, 'no-content');
    lowTipId = template.id as string;
    jobs.push({ slug: 'lowrisk', content: template.content as string });
  }

  let citeHigh: string[] = [...HIGH_RISK_REFERENCES];
  let citeLow: string[] = [...LOW_RISK_REFERENCES];
  try {
    const { data: refs } = await admin.from('tip_references').select('citation').order('position');
    if (refs?.length) {
      citeHigh = refs.map((row) => row.citation as string);
      citeLow = refs.slice(0, 2).map((row) => row.citation as string);
    }
    if (!high && lowTipId) {
      const { data: linked } = await admin
        .from('low_tip_reference_links')
        .select('tip_references!inner(position,citation)')
        .eq('monthly_tip_id', lowTipId);
      const rows = (linked ?? []).map((row) => {
        const ref = (row as {
          tip_references: { position: number; citation: string } | { position: number; citation: string }[];
        }).tip_references;
        return Array.isArray(ref) ? ref[0] : ref;
      }).filter((ref) => ref !== undefined);
      if (rows.length) {
        citeLow = rows.sort((a, b) => a.position - b.position).map((row) => row.citation);
      }
    }
  } catch {
    /* Pre-migration fallback to built-in citations. */
  }

  const sms: AutoTipTotals = { ...ZERO };
  let notices = 0;
  for (const job of jobs) {
    const eventKey = autoTipEventKey(motherId, month, job.slug);
    const { error: queueError } = await admin.from('maternal_sms_events').upsert(
      {
        event_key: eventKey,
        pregnant_mother_id: motherId,
        message: tipSmsText(job.content, high),
        message_type: 'health_tip',
        created_by: actorId,
      },
      { onConflict: 'event_key,pregnant_mother_id', ignoreDuplicates: true },
    );
    if (queueError) throw new Error('The monthly tip SMS could not be queued.');
    const notice = await createMaternalNotification(admin, {
      pregnantMotherId: motherId,
      eventKey,
      category: 'health_tip',
      title: tipTitle(month, high),
      message: tipNoticeText(job.content, high, high ? (job.refs ?? citeHigh) : citeLow),
    });
    if (notice) notices++;
    const summary = await dispatchSmsEvent(eventKey, actorId);
    sms.total += summary.total;
    sms.submitted += summary.submitted;
    sms.failed += summary.failed;
    sms.invalid += summary.invalid;
    sms.blocked += summary.blocked;
    sms.pending += summary.pending;
  }
  return { month, sms, notices, skipped: [] };
}
