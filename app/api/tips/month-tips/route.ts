import { NextRequest, NextResponse } from 'next/server';
import { requireApiPermission } from '@/utils/auth/api';
import { createAdminClient } from '@/utils/supabase/admin';
import { canManageHealthTips } from '@/utils/auth/permissions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Shared nurse-only guard for low-risk tip edits. */
async function guard(request: NextRequest) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
    return { error: NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 }) };
  }
  const auth = await requireApiPermission();
  if (auth.error) return { error: auth.error };
  if (!canManageHealthTips(auth.profile?.role)) {
    return { error: NextResponse.json({ error: 'Only authorized care reviewers can edit health tips.' }, { status: 403 }) };
  }
  return {};
}

/* Nurse-only upsert for one low-risk tip row plus its reference links. */
export async function PATCH(request: NextRequest) {
  const blocked = await guard(request);
  if (blocked.error) return blocked.error;
  const body = await request.json().catch(() => null) as {
    month?: unknown; monthLabel?: unknown; content?: unknown; referenceIds?: unknown;
  } | null;
  const month = typeof body?.month === 'number' ? body.month : Number(body?.month);
  const monthLabel = typeof body?.monthLabel === 'string' ? body.monthLabel.trim() : '';
  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  const referenceIds = Array.isArray(body?.referenceIds) ? body.referenceIds : null;
  if (!Number.isInteger(month) || month < 1 || month > 9) {
    return NextResponse.json({ error: 'Choose a valid month.' }, { status: 400 });
  }
  if (monthLabel.length > 120) {
    return NextResponse.json({ error: 'Month label is too long (maximum 120 characters).' }, { status: 400 });
  }
  if (!content || content.length > 2000) {
    return NextResponse.json({ error: 'Health tip text is required (maximum 2000 characters).' }, { status: 400 });
  }
  if (!referenceIds || referenceIds.length > 50 || !referenceIds.every((id) => typeof id === 'string' && UUID.test(id))) {
    return NextResponse.json({ error: 'Choose valid references.' }, { status: 400 });
  }
  const admin = createAdminClient();
  const wanted = [...new Set(referenceIds as string[])];
  if (wanted.length) {
    const { data: found, error: foundError } = await admin.from('tip_references').select('id').in('id', wanted);
    if (foundError) return NextResponse.json({ error: foundError.message }, { status: 500 });
    if ((found ?? []).length !== wanted.length) {
      return NextResponse.json({ error: 'Choose valid references.' }, { status: 400 });
    }
  }
  const { data: existing } = await admin
    .from('monthly_tips')
    .select('id')
    .eq('month', month)
    .eq('risk_level', 'low')
    .maybeSingle();
  let tipId = existing?.id as string | undefined;
  if (tipId) {
    const { error } = await admin
      .from('monthly_tips')
      .update({ content, month_label: monthLabel })
      .eq('id', tipId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { data, error } = await admin
      .from('monthly_tips')
      .insert({ month, risk_level: 'low', title: `Month ${month}`, content, month_label: monthLabel })
      .select('id')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    tipId = data.id as string;
  }
  const { error: clearError } = await admin.from('low_tip_reference_links').delete().eq('monthly_tip_id', tipId);
  if (clearError) return NextResponse.json({ error: clearError.message }, { status: 500 });
  if (wanted.length) {
    const { error: linkError } = await admin
      .from('low_tip_reference_links')
      .insert(wanted.map((reference_id) => ({ monthly_tip_id: tipId, reference_id })));
    if (linkError) return NextResponse.json({ error: linkError.message }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}

/* Nurse-only delete for one low-risk tip row. Its reference links cascade. */
export async function DELETE(request: NextRequest) {
  const blocked = await guard(request);
  if (blocked.error) return blocked.error;
  const body = await request.json().catch(() => null) as { month?: unknown } | null;
  const month = typeof body?.month === 'number' ? body.month : Number(body?.month);
  if (!Number.isInteger(month) || month < 1 || month > 9) {
    return NextResponse.json({ error: 'Choose a valid month.' }, { status: 400 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('monthly_tips')
    .delete()
    .eq('month', month)
    .eq('risk_level', 'low')
    .select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Health tip not found.' }, { status: 404 });
  return NextResponse.json({ success: true });
}
