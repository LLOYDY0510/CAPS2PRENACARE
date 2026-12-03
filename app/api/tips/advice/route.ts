import { NextRequest, NextResponse } from 'next/server';
import { requireApiPermission } from '@/utils/auth/api';
import { createAdminClient } from '@/utils/supabase/admin';
import { canManageHealthTips } from '@/utils/auth/permissions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Nurse-only edit for one high-risk advice cell (label + month). */
export async function PATCH(request: NextRequest) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  const auth = await requireApiPermission();
  if (auth.error) return auth.error;
  if (!canManageHealthTips(auth.profile?.role)) {
    return NextResponse.json({ error: 'Only authorized care reviewers can edit advice content.' }, { status: 403 });
  }
  const body = await request.json().catch(() => null) as {
    indicatorLabel?: unknown; month?: unknown; content?: unknown; referenceIds?: unknown;
  } | null;
  const label = typeof body?.indicatorLabel === 'string' ? body.indicatorLabel.trim() : '';
  const month = typeof body?.month === 'number' ? body.month : Number(body?.month);
  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  const referenceIds = Array.isArray(body?.referenceIds) ? body.referenceIds : null;
  if (!label || label.length > 500 || !Number.isInteger(month) || month < 1 || month > 9) {
    return NextResponse.json({ error: 'Choose a valid advice row and month.' }, { status: 400 });
  }
  if (!content || content.length > 2000) {
    return NextResponse.json({ error: 'Advice text is required (maximum 2000 characters).' }, { status: 400 });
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
  const { data, error } = await admin
    .from('indicator_monthly_advice')
    .update({ content })
    .eq('indicator_label', label)
    .eq('month', month)
    .select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Advice row not found.' }, { status: 404 });
  const adviceId = (data[0] as { id: string }).id;
  const { error: clearError } = await admin.from('high_advice_reference_links').delete().eq('advice_id', adviceId);
  if (clearError) return NextResponse.json({ error: clearError.message }, { status: 500 });
  if (wanted.length) {
    const { error: linkError } = await admin
      .from('high_advice_reference_links')
      .insert(wanted.map((reference_id) => ({ advice_id: adviceId, reference_id })));
    if (linkError) return NextResponse.json({ error: linkError.message }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
