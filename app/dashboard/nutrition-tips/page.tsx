import { collectRows } from '@/utils/supabase/collectRows';
import TipsContentLibrary from '@/components/tips/TipsContentLibrary';
import { createAdminClient } from '@/utils/supabase/admin';
import { requireHealthTipsManagement } from '@/utils/auth/middleware';
import PageHeader from '@/components/ui/PageHeader';
import { Salad } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function NutritionTipsPage() {
  const { supabase } = await requireHealthTipsManagement();

  const { data: monthlyTips } = await supabase
    .from('monthly_tips')
    .select('id, month, risk_level, title, content, month_label')
    .order('month', { ascending: true })
    .order('risk_level', { ascending: true });

  // Advice library is service-only by RLS, so the server reads it for the nurse view.
  const { data: adviceRows } = await collectRows((start, end) => createAdminClient()
    .from('indicator_monthly_advice')
    .select('id, indicator_label, month, content')
    .order('month', { ascending: true }).order('indicator_label').range(start, end));

  const { data: tipRefs } = await collectRows((start, end) => createAdminClient()
    .from('tip_references')
    .select('id, position, citation')
    .order('position', { ascending: true }).range(start, end));

  const { data: lowLinks } = await collectRows((start, end) => createAdminClient()
    .from('low_tip_reference_links')
    .select('monthly_tip_id, reference_id')
    .range(start, end));

  const { data: highLinks } = await collectRows((start, end) => createAdminClient()
    .from('high_advice_reference_links')
    .select('advice_id, reference_id')
    .range(start, end));

  return (
    <div className="space-y-6 anim-fade-up">
      <PageHeader
        title="Health & Nutrition Tips"
        subtitle="Browse month-by-month maternal guidance and references"
        icon={Salad}
        badge="Maternal Care"
      />

      <TipsContentLibrary
        advice={adviceRows ?? []}
        highLinks={(highLinks ?? []).map((link) => ({ adviceId: link.advice_id, referenceId: link.reference_id }))}
        lowTips={(monthlyTips ?? []).filter((tip) => tip.risk_level === 'low').map((tip) => ({ id: tip.id, month: tip.month, monthLabel: tip.month_label ?? '', content: tip.content }))}
        lowLinks={(lowLinks ?? []).map((link) => ({ tipId: link.monthly_tip_id, referenceId: link.reference_id }))}
        references={tipRefs ?? []}
        refsManaged={(tipRefs ?? []).length > 0}
      />
    </div>
  );
}
