import { useState, useEffect } from 'react';
import { api } from '../api';
import { Link } from 'react-router-dom';
import { getThemeSetting, setThemeSetting } from '../theme';
import { getDiagnostics, flushSync, pendingCount } from '../localSetStore';

export default function Settings() {
  const [goal, setGoal] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [recalcResult, setRecalcResult] = useState(null);
  const [saved, setSaved] = useState(false);
  const [theme, setTheme] = useState(getThemeSetting);
  const [exporting, setExporting] = useState(null);
  const [syncDiag, setSyncDiag] = useState(null);
  const [flushing, setFlushing] = useState(false);
  const [volumeDiag, setVolumeDiag] = useState(null);
  const [versionInfo, setVersionInfo] = useState(null);

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash === 'equipment' || hash === 'training') {
      setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
      }, 400);
    }
  }, []);

  useEffect(() => {
    api.getGoal().then(g => {
      setGoal(g);
      setForm({
        start_weight_kg: g.start_weight_kg,
        goal_weight_kg: g.goal_weight_kg,
        height_cm: g.height_cm,
        age: g.age,
        activity_multiplier: g.activity_multiplier,
        current_calorie_target: g.current_calorie_target,
        current_protein_target_g: g.current_protein_target_g,
        current_fat_target_g: g.current_fat_target_g,
        current_carb_target_g: g.current_carb_target_g,
        current_fiber_target_g: g.current_fiber_target_g || 32,
        current_sugar_limit_g: g.current_sugar_limit_g || 50,
        weekly_point_threshold: g.weekly_point_threshold || 315,
        reward_credit_amount: g.reward_credit_amount || 2000,
        calorie_override: g.calorie_override,
        protein_override: g.protein_override,
        fat_override: g.fat_override,
        carb_override: g.carb_override,
        deficit_pct: g.deficit_pct ?? 0.25,
        enable_chest_measurement: g.enable_chest_measurement || 0,
        enable_hips_measurement: g.enable_hips_measurement || 0,
        rest_day_reduction: g.rest_day_reduction || 150,
        goal_date: g.goal_date || '',
        waist_goal_cm: g.waist_goal_cm || '',
        maintenance_start: g.maintenance_start || '',
        maintenance_end: g.maintenance_end || '',
        step_target_weekday: g.step_target_weekday || 12000,
        step_target_weekend: g.step_target_weekend || 10000,
        tdee_source_preference: g.tdee_source_preference || 'auto',
      });
    });
  }, []);

  useEffect(() => {
    api.getVersion().then(setVersionInfo).catch(() => {});
  }, []);

  const versionStale = versionInfo && typeof __BUILD_SHA__ !== 'undefined'
    && __BUILD_SHA__ !== 'dev' && versionInfo.sha !== 'dev'
    && __BUILD_SHA__ !== versionInfo.sha;

  async function handleForceUpdate() {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations() || [];
      await Promise.all(regs.map(r => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    } catch {}
    window.location.reload();
  }

  function set(k, v) { setForm(f => ({ ...f, [k]: v })); }

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    try {
      const updated = await api.updateGoal({
        ...form,
        start_weight_kg: parseFloat(form.start_weight_kg),
        goal_weight_kg: parseFloat(form.goal_weight_kg),
        height_cm: parseFloat(form.height_cm),
        age: parseInt(form.age),
        activity_multiplier: parseFloat(form.activity_multiplier),
        current_calorie_target: parseFloat(form.current_calorie_target),
        current_protein_target_g: parseFloat(form.current_protein_target_g),
        current_fat_target_g: parseFloat(form.current_fat_target_g),
        current_carb_target_g: parseFloat(form.current_carb_target_g),
        current_fiber_target_g: parseFloat(form.current_fiber_target_g),
        current_sugar_limit_g: parseFloat(form.current_sugar_limit_g),
        weekly_point_threshold: parseInt(form.weekly_point_threshold),
        reward_credit_amount: parseFloat(form.reward_credit_amount) || 2000,
        deficit_pct: parseFloat(form.deficit_pct),
        enable_chest_measurement: form.enable_chest_measurement ? 1 : 0,
        enable_hips_measurement: form.enable_hips_measurement ? 1 : 0,
        rest_day_reduction: parseInt(form.rest_day_reduction) || 150,
        goal_date: form.goal_date || null,
        waist_goal_cm: form.waist_goal_cm ? parseFloat(form.waist_goal_cm) : null,
        maintenance_start: form.maintenance_start || null,
        maintenance_end: form.maintenance_end || null,
        step_target_weekday: parseInt(form.step_target_weekday) || 12000,
        step_target_weekend: parseInt(form.step_target_weekend) || 10000,
        tdee_source_preference: form.tdee_source_preference || 'auto',
      });
      setGoal(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  async function handleRecalculate() {
    setRecalculating(true);
    setRecalcResult(null);
    try {
      const result = await api.recalculateMacros();
      setRecalcResult(result);
      const g = result.goal;
      setForm(f => ({
        ...f,
        current_calorie_target: g.current_calorie_target,
        current_protein_target_g: g.current_protein_target_g,
        current_fat_target_g: g.current_fat_target_g,
        current_carb_target_g: g.current_carb_target_g,
      }));
    } catch (e) {
      setRecalcResult({ error: e.message });
    } finally {
      setRecalculating(false);
    }
  }

  async function handleExport(format) {
    setExporting(format);
    try {
      const res = await fetch(`/api/export/${format}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().split('T')[0];
      a.download = format === 'csv'
        ? `earned-export-${dateStr}.csv`
        : `earned-export-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Export failed:', e);
    }
    setExporting(null);
  }

  if (!goal) return (
    <div className="flex justify-center items-center h-64">
      <div className="w-7 h-7 border-2 border-hair border-t-points rounded-full animate-spin" />
    </div>
  );

  const { rolling_avg_weight, computed_targets } = goal;

  return (
    <div className="px-4 pb-8">
      <div className="pt-5 pb-5 flex items-center gap-3">
        <Link to="/" className="w-8 h-8 flex items-center justify-center rounded-full bg-card text-tx-3 press-scale">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </Link>
        <h1 className="text-[22px] font-bold text-tx">Settings</h1>
      </div>

      {versionStale && (
        <div className="mb-4 bg-danger/10 border border-danger/30 rounded-card p-4 stagger-enter">
          <p className="text-sm font-semibold text-danger">New version available</p>
          <p className="text-xs text-tx-2 mt-1">
            You're running <span className="font-mono">{typeof __BUILD_SHA__ !== 'undefined' ? __BUILD_SHA__ : '?'}</span>,
            server has <span className="font-mono">{versionInfo.sha}</span>.
          </p>
          <button
            onClick={handleForceUpdate}
            className="mt-2 px-4 py-2 rounded-card text-sm font-semibold bg-danger text-white press-scale"
          >
            Update now
          </button>
        </div>
      )}

      {/* TDEE & Rolling average info */}
      {rolling_avg_weight && (
        <div className="mb-4 tint-points border border-points/20 rounded-card p-4 stagger-enter">
          <p className="text-sm text-tx">Current 7-day average: <span className="font-num font-semibold">{rolling_avg_weight} kg</span></p>

          {/* Both TDEE numbers side by side */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className={`rounded-lg p-2.5 border ${computed_targets?.source === 'observed' ? 'border-points/40 bg-points/5' : 'border-hair bg-card-2'}`}>
              <p className="text-[11px] font-semibold text-tx-3 uppercase tracking-wider">Measured</p>
              <p className="font-num text-lg font-bold text-tx">
                {goal.tdee_info?.source === 'observed' ? goal.tdee_info.observed_tdee : (goal.tdee_info?.raw_observed || '—')}
              </p>
              {goal.tdee_info?.source === 'observed' && <p className="text-[10px] text-tx-3">from last {goal.tdee_info.window_days} days</p>}
              {goal.tdee_info?.was_clamped && <p className="text-[10px] text-amber-500">rejected</p>}
              {goal.tdee_info?.source === 'formula' && !goal.tdee_info?.raw_observed && <p className="text-[10px] text-tx-3">insufficient data</p>}
            </div>
            <div className={`rounded-lg p-2.5 border ${computed_targets?.source === 'formula' ? 'border-points/40 bg-points/5' : 'border-hair bg-card-2'}`}>
              <p className="text-[11px] font-semibold text-tx-3 uppercase tracking-wider">Formula</p>
              <p className="font-num text-lg font-bold text-tx">{goal.tdee_info?.formula_tdee || computed_targets?.formula_tdee || '—'}</p>
              <p className="text-[10px] text-tx-3">× {form.activity_multiplier}</p>
            </div>
          </div>

          {/* Active source indicator */}
          <p className="mt-2 text-xs text-tx-2">
            Using <span className="font-semibold">{computed_targets?.source === 'observed' ? 'measured' : 'formula'}</span>
            {computed_targets ? ` (${computed_targets.tdee} kcal)` : ''} for your target.
          </p>

          {/* Rejection message for clamped TDEE */}
          {goal.tdee_info?.was_clamped && (
            <p className="mt-1 text-xs text-amber-500">
              Measurement rejected — logged intake implies maintenance of {goal.tdee_info.raw_observed}, outside the plausible range ({goal.tdee_info.sanity_lo}–{goal.tdee_info.sanity_hi}). This usually means intake is being under-logged.
            </p>
          )}

          {/* Floor binding message */}
          {computed_targets?.floored && (
            <p className="mt-1 text-xs text-amber-500">
              Target raised to the {computed_targets.floor.toLocaleString()} safety minimum — your deficit would otherwise put it at {computed_targets.unfloored_target.toLocaleString()}.
            </p>
          )}

          {/* Source preference selector */}
          <div className="mt-3">
            <p className="text-[11px] font-semibold text-tx-3 uppercase tracking-wider mb-1.5">TDEE source</p>
            <div className="flex gap-1.5">
              {[['auto', 'Auto'], ['measured', 'Measured'], ['formula', 'Formula']].map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => set('tdee_source_preference', key)}
                  className="px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors press-scale"
                  style={(form.tdee_source_preference || 'auto') === key ? {
                    background: 'var(--points)',
                    color: 'var(--on-accent)',
                  } : {
                    border: '1px solid var(--hair)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-tx-3 mt-1">
              {(form.tdee_source_preference || 'auto') === 'auto' && 'Uses measured when valid, otherwise formula.'}
              {form.tdee_source_preference === 'measured' && 'Always uses measured TDEE when available.'}
              {form.tdee_source_preference === 'formula' && 'Always uses the formula estimate.'}
            </p>
          </div>

          <button
            onClick={handleRecalculate}
            disabled={recalculating}
            className="mt-3 text-sm text-points border border-points/30 bg-card rounded-card px-3 py-1.5 disabled:opacity-40 press-scale"
          >
            {recalculating ? 'Recalculating...' : 'Recalculate targets from avg weight'}
          </button>
          {recalcResult && !recalcResult.error && (
            <div className="mt-2 text-xs text-tx-3">
              {recalcResult.changes?.length > 0
                ? recalcResult.changes.map((c, i) => <p key={i}>{c}</p>)
                : <p>Targets are already up to date</p>
              }
            </div>
          )}
          {recalcResult?.error && <p className="mt-2 text-xs text-danger">{recalcResult.error}</p>}
        </div>
      )}

      {/* Pending TDEE change acceptance */}
      {goal.pending_calorie_target && (
        <div className="mb-4 border border-amber-500/30 bg-amber-500/5 rounded-card p-4 stagger-enter">
          <p className="text-sm font-semibold text-tx">Target change needs approval</p>
          <p className="text-xs text-tx-2 mt-1">
            Your measured maintenance suggests a new calorie target of <span className="font-num font-semibold">{Math.round(goal.pending_calorie_target)}</span> kcal
            (currently <span className="font-num">{Math.round(goal.current_calorie_target)}</span>).
            This is a {Math.abs(Math.round(goal.pending_calorie_target - goal.current_calorie_target))} kcal change.
          </p>
          <div className="flex gap-2 mt-3">
            <button
              onClick={async () => {
                const updated = await api.acceptTDEE();
                setGoal(prev => ({ ...prev, ...updated, pending_calorie_target: null, pending_tdee: null }));
                setForm(f => ({
                  ...f,
                  current_calorie_target: updated.current_calorie_target,
                  current_protein_target_g: updated.current_protein_target_g,
                  current_fat_target_g: updated.current_fat_target_g,
                  current_carb_target_g: updated.current_carb_target_g,
                }));
              }}
              className="flex-1 py-2 rounded-card text-sm bg-points text-white press-scale"
            >
              Accept
            </button>
            <button
              onClick={async () => {
                const updated = await api.dismissTDEE();
                setGoal(prev => ({ ...prev, ...updated, pending_calorie_target: null, pending_tdee: null }));
              }}
              className="flex-1 py-2 rounded-card text-sm border border-hair bg-card text-tx-3 press-scale"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <Section title="Goal">
          <Row label="Starting weight (kg)" value={form.start_weight_kg} onChange={v => set('start_weight_kg', v)} type="number" step="0.1" />
          <Row label="Goal weight (kg)" value={form.goal_weight_kg} onChange={v => set('goal_weight_kg', v)} type="number" step="0.1" />
          <Row label="Goal date" value={form.goal_date} onChange={v => set('goal_date', v)} type="date" />
          <Row label="Waist goal (cm)" value={form.waist_goal_cm} onChange={v => set('waist_goal_cm', v)} type="number" step="0.5" />
        </Section>

        <Section title="Maintenance period">
          <p className="text-xs text-tx-3 mb-2">During this period, your calorie target switches to maintenance (no deficit). Streaks and points continue normally.</p>
          <Row label="Start date" value={form.maintenance_start} onChange={v => set('maintenance_start', v)} type="date" />
          <Row label="End date" value={form.maintenance_end} onChange={v => set('maintenance_end', v)} type="date" />
        </Section>

        <Section title="Steps">
          <p className="text-xs text-tx-3 mb-2">Daily step targets. Hitting target earns 5 points.</p>
          <Row label="Weekday target" value={form.step_target_weekday} onChange={v => set('step_target_weekday', v)} type="number" step="1000" />
          <Row label="Weekend target" value={form.step_target_weekend} onChange={v => set('step_target_weekend', v)} type="number" step="1000" />
        </Section>

        <Section title="Body stats">
          <Row label="Height (cm)" value={form.height_cm} onChange={v => set('height_cm', v)} type="number" />
          <Row label="Age" value={form.age} onChange={v => set('age', v)} type="number" />
          <Row label="Activity multiplier" value={form.activity_multiplier} onChange={v => set('activity_multiplier', v)} type="number" step="0.05" />
          <p className="text-xs text-tx-3 px-1">1.2 = sedentary, 1.375 = light, 1.45 = moderate, 1.55 = very active</p>
        </Section>

        <Section title="Deficit">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm text-tx-2">Deficit percentage</label>
              <span className="text-sm font-num text-tx">{Math.round((parseFloat(form.deficit_pct) || 0.25) * 100)}%</span>
            </div>
            <input
              type="range"
              min="0.15"
              max="0.25"
              step="0.01"
              value={form.deficit_pct || 0.21}
              onChange={e => set('deficit_pct', parseFloat(e.target.value))}
              className="w-full accent-[var(--points)]"
            />
            <div className="flex justify-between text-[10px] text-tx-3">
              <span>15% (gentle)</span>
              <span>25% (max safe)</span>
            </div>
            <p className="text-xs text-tx-3 px-1">Target = TDEE × (1 − deficit%). Capped at 25% to preserve muscle.</p>
            {computed_targets?.floored && (
              <p className="text-xs text-amber-500 px-1">Target raised to the {computed_targets.floor?.toLocaleString()} safety minimum — your deficit would otherwise put it at {computed_targets.unfloored_target?.toLocaleString()}.</p>
            )}
          </div>
        </Section>

        <Section title="Measurements">
          <p className="text-xs text-tx-3 mb-2">Waist is always tracked. Enable optional measurements below.</p>
          <ToggleRow label="Chest measurement" checked={!!form.enable_chest_measurement} onChange={v => set('enable_chest_measurement', v ? 1 : 0)} />
          <ToggleRow label="Hips measurement" checked={!!form.enable_hips_measurement} onChange={v => set('enable_hips_measurement', v ? 1 : 0)} />
        </Section>

        <Section title="Rest-day cycling">
          <p className="text-xs text-tx-3 mb-2">Calorie reduction on rest days. Taken from carbs; protein and fat stay the same.</p>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min="100"
              max="250"
              step="25"
              value={form.rest_day_reduction || 150}
              onChange={e => set('rest_day_reduction', parseInt(e.target.value))}
              className="flex-1"
            />
            <span className="text-sm font-num text-tx w-16 text-right">−{form.rest_day_reduction || 150} kcal</span>
          </div>
        </Section>

        <Section title="Daily targets">
          <div className="space-y-3">
            <TargetRow label="Calories (kcal)" value={form.current_calorie_target} onChange={v => set('current_calorie_target', v)} override={form.calorie_override} onOverride={v => set('calorie_override', v)} />
            <TargetRow label="Protein (g)" value={form.current_protein_target_g} onChange={v => set('current_protein_target_g', v)} override={form.protein_override} onOverride={v => set('protein_override', v)} />
            <TargetRow label="Fat (g)" value={form.current_fat_target_g} onChange={v => set('current_fat_target_g', v)} override={form.fat_override} onOverride={v => set('fat_override', v)} />
            <TargetRow label="Carbs (g)" value={form.current_carb_target_g} onChange={v => set('current_carb_target_g', v)} override={form.carb_override} onOverride={v => set('carb_override', v)} />
          </div>
        </Section>

        <Section title="Fiber & Sugar">
          <Row label="Fiber target (g/day)" value={form.current_fiber_target_g} onChange={v => set('current_fiber_target_g', v)} type="number" />
          <p className="text-xs text-tx-3 px-1">Reach target = earn points. Default: 32g</p>
          <Row label="Sugar limit (g/day)" value={form.current_sugar_limit_g} onChange={v => set('current_sugar_limit_g', v)} type="number" />
          <p className="text-xs text-tx-3 px-1">Informational only — no penalty. Default: 50g</p>
        </Section>

        <Section title="Points">
          <Row label="Weekly reward threshold (pts)" value={form.weekly_point_threshold} onChange={v => set('weekly_point_threshold', v)} type="number" />
          <p className="text-xs text-tx-3 px-1">Default: 315 pts. Hit this to credit your reward bank.</p>
          <Row label="Weekly reward credit (₹)" value={form.reward_credit_amount} onChange={v => set('reward_credit_amount', v)} type="number" step="500" />
          <p className="text-xs text-tx-3 px-1">Amount credited to your bank each week you hit threshold.</p>
        </Section>

        <TrainingQueueSection />

        <KneeBlockSection />

        <EquipmentSection />

        <NotificationsSection />

        <Section title="Appearance">
          <p className="text-xs text-tx-3 mb-2">Theme</p>
          <div className="flex gap-2">
            {[
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
              { id: 'system', label: 'System' },
            ].map(opt => (
              <button
                key={opt.id}
                onClick={() => { setTheme(opt.id); setThemeSetting(opt.id); }}
                className={`flex-1 py-2 rounded-card text-sm border transition-colors press-scale ${
                  theme === opt.id
                    ? 'border-points tint-points text-points'
                    : 'border-hair bg-card text-tx-3'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Export data">
          <p className="text-xs text-tx-3 mb-1">Download all your logged data as a single CSV or JSON file.</p>
          <div className="flex gap-2">
            <button
              onClick={() => handleExport('csv')}
              disabled={!!exporting}
              className="flex-1 py-2.5 rounded-card text-sm border border-hair bg-card text-tx press-scale disabled:opacity-40"
            >
              {exporting === 'csv' ? 'Preparing...' : 'CSV'}
            </button>
            <button
              onClick={() => handleExport('json')}
              disabled={!!exporting}
              className="flex-1 py-2.5 rounded-card text-sm border border-hair bg-card text-tx press-scale disabled:opacity-40"
            >
              {exporting === 'json' ? 'Preparing...' : 'JSON'}
            </button>
          </div>
        </Section>

        <Section title="Sync diagnostics">
          <div className="space-y-3">
            <button
              onClick={async () => { setSyncDiag(await getDiagnostics()); }}
              className="w-full py-2.5 rounded-card text-sm border border-hair bg-card text-tx press-scale"
            >
              Check sync status
            </button>
            {syncDiag && (
              <div className="space-y-2 text-sm text-tx-2">
                <div className="flex justify-between">
                  <span>Local sets</span>
                  <span className="font-num">{syncDiag.totalLocal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pending sync</span>
                  <span className={`font-num ${syncDiag.pendingSync > 0 ? 'text-red-400' : 'text-points'}`}>
                    {syncDiag.pendingSync}
                  </span>
                </div>
                {syncDiag.pendingSync > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span>Max retries</span>
                      <span className="font-num">{syncDiag.maxRetries}</span>
                    </div>
                    <button
                      onClick={async () => {
                        setFlushing(true);
                        try {
                          await flushSync();
                          setSyncDiag(await getDiagnostics());
                        } finally { setFlushing(false); }
                      }}
                      disabled={flushing}
                      className="w-full py-2.5 rounded-card text-sm bg-points text-white press-scale disabled:opacity-40"
                    >
                      {flushing ? 'Syncing...' : 'Force sync now'}
                    </button>
                    <div className="text-xs text-tx-3 space-y-1">
                      {syncDiag.pendingSets.map(s => (
                        <div key={s.client_uuid} className="flex justify-between font-num">
                          <span>Ex {s.exercise_id} / Set {s.set_number}</span>
                          <span>{s.retries} retries</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </Section>

        <Section title="Volume diagnostics">
          <button
            onClick={async () => { try { const v = await api.getVolumeSummary(); setVolumeDiag(v); } catch {} }}
            className="w-full py-2.5 rounded-card text-sm border border-hair bg-card text-tx press-scale"
          >
            Check muscle mapping
          </button>
          {volumeDiag?.unmapped_exercises && Object.keys(volumeDiag.unmapped_exercises).length > 0 && (
            <div className="mt-2 text-sm">
              <div className="text-cal font-bold text-xs mb-1">Unmapped exercises</div>
              {Object.entries(volumeDiag.unmapped_exercises).map(([name, sets]) => (
                <div key={name} className="flex justify-between text-tx-2">
                  <span>{name}</span>
                  <span className="font-num">{sets} sets</span>
                </div>
              ))}
            </div>
          )}
          {volumeDiag && !volumeDiag.unmapped_exercises && (
            <div className="mt-2 text-sm text-points">All exercises mapped</div>
          )}
        </Section>

        <button
          onClick={handleSave}
          disabled={saving}
          className={`w-full py-3.5 rounded-card text-sm transition-colors press-scale ${
            saved ? 'bg-points text-white' : 'bg-points text-white'
          } disabled:opacity-40`}
        >
          {saving ? 'Saving...' : saved ? 'Saved!' : 'Save settings'}
        </button>

        {versionInfo && (
          <p className="text-center text-[11px] text-tx-3 mt-4 font-mono">
            Build {typeof __BUILD_SHA__ !== 'undefined' ? __BUILD_SHA__ : '?'}
            {' · '}
            {versionInfo.builtAt ? new Date(versionInfo.builtAt).toLocaleDateString() : '?'}
            {' · '}
            server up {versionInfo.startedAt ? formatUptime(versionInfo.startedAt) : '?'}
          </p>
        )}
      </div>
    </div>
  );
}

function formatUptime(isoString) {
  const ms = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

function TrainingQueueSection() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.getRotation().then(setData).catch(() => {});
  }, []);

  if (!data) return (
    <div className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <h2 className="text-sm font-semibold text-tx">Training queue</h2>
      <p className="text-xs text-tx-3">Loading...</p>
    </div>
  );

  const { queue, last_completed } = data;
  const lastLabel = last_completed
    ? `${last_completed.type.replace(/_/g, ' ')} on ${last_completed.date}`
    : 'none';

  return (
    <div id="training" className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <h2 className="text-sm font-semibold text-tx">Training queue</h2>
      <p className="text-xs text-tx-3">4-day upper/lower rotation. Derived from last completed session.</p>
      <p className="text-[11px] text-tx-3">Last completed: <span className="font-semibold text-tx-2">{lastLabel}</span></p>
      <div className="space-y-1.5">
        {queue.slice(0, 3).map((w, i) => (
          <div key={w.type} className={`flex items-center gap-2.5 py-1.5 px-2.5 rounded-lg ${i === 0 ? 'bg-points/10 border border-points/20' : 'bg-card-2'}`}>
            <span className={`text-xs font-bold w-5 ${i === 0 ? 'text-points' : 'text-tx-3'}`}>{i === 0 ? 'Next' : i + 1}</span>
            <div className="flex-1 min-w-0">
              <span className={`text-[13px] font-semibold ${i === 0 ? 'text-tx' : 'text-tx-2'}`}>{w.label}</span>
              <span className="text-[11px] text-tx-3 ml-1.5">{w.subtitle}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function KneeBlockSection() {
  const [active, setActive] = useState(null);
  const [startDate, setStartDate] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getRotation().then(d => {
      setActive(!!d.knee_block_active);
    }).catch(() => {});
    api.getGoal().then(g => {
      setStartDate(g.knee_block_start_date || null);
    }).catch(() => {});
  }, []);

  async function toggle() {
    setSaving(true);
    try {
      const next = !active;
      await api.setKneeBlock(next);
      setActive(next);
      if (next) {
        setStartDate(new Date().toISOString().split('T')[0]);
      } else {
        setStartDate(null);
      }
    } finally {
      setSaving(false);
    }
  }

  if (active === null) return null;

  const daysActive = active && startDate
    ? Math.floor((Date.now() - new Date(startDate + 'T12:00:00Z').getTime()) / 86400000)
    : 0;

  return (
    <div className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <h2 className="text-sm font-semibold text-tx">Knee block</h2>
      <p className="text-xs text-tx-3">
        Pauses all quad-loading exercises for knee recovery. Switches to 3 upper + 1 lower rotation.
      </p>
      <div className="flex items-center justify-between">
        <span className="text-sm text-tx-2">{active ? 'Active' : 'Off'}</span>
        <button
          onClick={toggle}
          disabled={saving}
          className={`w-10 h-6 rounded-full transition-colors ${active ? 'bg-points' : 'bg-card-2 border border-hair'}`}
        >
          <div className={`w-4 h-4 rounded-full bg-white shadow transition-transform mx-1 ${active ? 'translate-x-4' : ''}`} />
        </button>
      </div>
      {active && startDate && (
        <p className="text-xs text-tx-3">
          Started {startDate} — {daysActive} day{daysActive !== 1 ? 's' : ''} active
        </p>
      )}
    </div>
  );
}

function EquipmentSection() {
  const [data, setData] = useState(null);
  const [availability, setAvailability] = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.getEquipment().then(d => {
      setData(d);
      setAvailability(d.availability || {});
    });
  }, []);

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    try {
      await api.updateEquipment(availability);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  function toggleEquipment(key) {
    setAvailability(prev => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleCategory(categoryItems, allOn) {
    setAvailability(prev => {
      const updated = { ...prev };
      for (const item of categoryItems) {
        updated[item.key] = !allOn;
      }
      return updated;
    });
  }

  if (!data) return (
    <div className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <h2 className="text-sm font-semibold text-tx">My gym equipment</h2>
      <p className="text-xs text-tx-3">Loading...</p>
    </div>
  );

  const catalog = data.catalog || [];
  const categories = [...new Set(catalog.map(e => e.category))];

  return (
    <div id="equipment" className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-tx">My gym equipment</h2>
        <span className="text-[11px] text-tx-3">
          {Object.values(availability).filter(Boolean).length} / {catalog.length}
        </span>
      </div>
      <p className="text-xs text-tx-3">Untick anything your gym doesn't have. We'll only program exercises you can actually do.</p>

      {categories.map(cat => {
        const items = catalog.filter(e => e.category === cat);
        const allOn = items.every(e => availability[e.key] !== false);
        return (
          <div key={cat}>
            <div className="flex items-center justify-between mt-2 mb-1.5">
              <span className="text-[12px] font-bold text-tx-3 uppercase tracking-wider">{cat}</span>
              <button
                onClick={() => toggleCategory(items, allOn)}
                className="text-[11px] font-semibold text-points press-scale"
              >
                {allOn ? 'None' : 'All'}
              </button>
            </div>
            <div className="space-y-1">
              {items.map(eq => (
                <button
                  key={eq.key}
                  onClick={() => toggleEquipment(eq.key)}
                  className="flex items-center gap-2.5 w-full py-1.5 press-scale"
                >
                  <div
                    className="w-5 h-5 rounded flex-shrink-0 flex items-center justify-center text-[12px] transition-colors"
                    style={{
                      background: availability[eq.key] !== false ? 'var(--points)' : 'transparent',
                      border: availability[eq.key] !== false ? '1px solid var(--points)' : '1px solid var(--hair)',
                      color: availability[eq.key] !== false ? 'white' : 'transparent',
                    }}
                  >
                    {availability[eq.key] !== false ? '\u2713' : ''}
                  </div>
                  <span className="text-[13.5px] text-tx-2 text-left">{eq.label}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full py-2.5 rounded-card text-sm transition-colors press-scale bg-points text-white disabled:opacity-40 mt-2"
      >
        {saving ? 'Saving...' : saved ? 'Saved!' : 'Save equipment'}
      </button>
    </div>
  );
}

function NotificationsSection() {
  const [pushState, setPushState] = useState({
    supported: false, subscribed: false, permissionDenied: false,
    measurement_reminder: false, stale_workout: false,
    food_reminder: false, food_reminder_time: '21:00', goal_checkin: true,
    vapid_configured: false, loading: true, error: null,
  });
  const [testResult, setTestResult] = useState(null);
  const [subEndpoint, setSubEndpoint] = useState(null);
  const [showDiag, setShowDiag] = useState(false);
  const [diag, setDiag] = useState(null);
  const [vapidKey, setVapidKey] = useState(null); // pre-fetched for iOS gesture safety

  // Pre-fetch VAPID key at mount so enableNotifications doesn't need async before requestPermission
  useEffect(() => {
    api.getVapidKey().then(r => setVapidKey(r.publicKey)).catch(() => {});
  }, []);

  useEffect(() => {
    async function check() {
      try {
        const hasServiceWorker = 'serviceWorker' in navigator;
        const hasPushManager = 'PushManager' in window;
        const hasNotification = typeof Notification !== 'undefined';

        if (!hasServiceWorker || !hasPushManager || !hasNotification) {
          setPushState(s => ({ ...s, supported: false, loading: false,
            error: `SW:${hasServiceWorker} Push:${hasPushManager} Notif:${hasNotification}` }));
          return;
        }

        const permState = Notification.permission;
        if (permState === 'denied') {
          setPushState(s => ({ ...s, supported: true, permissionDenied: true, loading: false }));
          return;
        }

        const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
        await reg.update().catch(() => {});
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          setSubEndpoint(sub.endpoint);
          const status = await api.getPushStatus(sub.endpoint);
          setPushState({
            supported: true, subscribed: true, permissionDenied: false,
            measurement_reminder: status.measurement_reminder,
            stale_workout: status.stale_workout,
            food_reminder: status.food_reminder,
            food_reminder_time: status.food_reminder_time || '21:00',
            goal_checkin: status.goal_checkin,
            vapid_configured: status.vapid_configured,
            loading: false, error: null,
          });
        } else {
          setPushState(s => ({ ...s, supported: true, loading: false }));
        }
      } catch (e) {
        setPushState(s => ({ ...s, supported: false, loading: false, error: e.message || 'Unknown error' }));
      }
    }
    check();
  }, []);

  // iOS-safe: no awaits before requestPermission. VAPID key is pre-fetched.
  async function enableNotifications() {
    try {
      // 1. Request permission FIRST (must be synchronous from user gesture on iOS)
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushState(s => ({ ...s, permissionDenied: perm === 'denied' }));
        return;
      }
      // 2. Register SW (permission already granted, safe to await)
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
      // 3. Use pre-fetched VAPID key
      const key = vapidKey || (await api.getVapidKey()).publicKey;
      if (!key) return;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
      setSubEndpoint(sub.endpoint);
      await api.subscribePush({
        subscription: sub.toJSON(),
        measurement_reminder: true, stale_workout: true,
        food_reminder: false, food_reminder_time: '21:00', goal_checkin: true,
      });
      setPushState(s => ({
        ...s, subscribed: true, permissionDenied: false,
        measurement_reminder: true, stale_workout: true,
        food_reminder: false, food_reminder_time: '21:00', goal_checkin: true,
      }));
    } catch (e) {
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
        setPushState(s => ({ ...s, permissionDenied: true }));
      } else {
        setPushState(s => ({ ...s, error: e.message || 'Enable failed' }));
      }
    }
  }

  async function updatePrefs(updates) {
    const next = { ...pushState, ...updates };
    setPushState(next);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await api.subscribePush({
          subscription: sub.toJSON(),
          measurement_reminder: next.measurement_reminder,
          stale_workout: next.stale_workout,
          food_reminder: next.food_reminder,
          food_reminder_time: next.food_reminder_time,
          goal_checkin: next.goal_checkin,
        });
      }
    } catch { /* silent */ }
  }

  async function disableNotifications() {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await api.unsubscribePush({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setSubEndpoint(null);
      setPushState(s => ({ ...s, subscribed: false, measurement_reminder: false, stale_workout: false, food_reminder: false }));
    } catch { /* silent */ }
  }

  async function handleTestPush() {
    if (!subEndpoint) {
      setTestResult('No subscription endpoint — try disabling and re-enabling');
      setTimeout(() => setTestResult(null), 5000);
      return;
    }
    setTestResult('sending');
    try {
      await api.testPush(subEndpoint);
      setTestResult('sent');
      setTimeout(() => setTestResult(null), 4000);
    } catch (e) {
      setTestResult(e.message || 'Send failed');
      setTimeout(() => setTestResult(null), 8000);
    }
  }

  async function runDiagnostics() {
    const results = {};

    // 1. HTTPS or localhost
    results.https = location.protocol === 'https:' || location.hostname === 'localhost';

    // 2. Standalone (home screen) mode
    results.standalone = window.matchMedia('(display-mode: standalone)').matches
      || navigator.standalone === true;

    // 3. Service Worker API
    results.swApi = 'serviceWorker' in navigator;

    // 4. SW registration
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      results.swRegistered = !!reg;
      if (reg) results.swState = reg.active ? 'active' : reg.waiting ? 'waiting' : reg.installing ? 'installing' : 'none';
    } catch { results.swRegistered = false; }

    // 5. Notification API available
    results.notifApi = typeof Notification !== 'undefined';
    results.notifPerm = results.notifApi ? Notification.permission : 'n/a';

    // 6. PushManager API
    results.pushApi = 'PushManager' in window;

    // 7. Push subscription
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      results.pushSub = !!sub;
      if (sub) results.pushEndpoint = sub.endpoint.slice(0, 60) + '...';
    } catch { results.pushSub = false; }

    // 8. VAPID key from server
    try {
      const { publicKey } = await api.getVapidKey();
      results.vapidKey = !!publicKey;
    } catch { results.vapidKey = false; }

    // 9. Scheduler status
    try {
      const sched = await api.getSchedulerStatus();
      results.schedulerLastRun = sched.last_run || 'never';
      results.vapidServer = sched.vapid_configured;
    } catch { results.schedulerLastRun = 'error'; results.vapidServer = false; }

    setDiag(results);
  }

  if (pushState.loading) {
    return (
      <div className="bg-card rounded-card p-4 space-y-3 stagger-enter">
        <h2 className="text-sm font-semibold text-tx">Notifications</h2>
        <p className="text-xs text-tx-3">Checking push support...</p>
      </div>
    );
  }

  const statusLabel = !pushState.supported ? 'Not supported'
    : pushState.permissionDenied ? 'Permission denied'
    : pushState.subscribed ? 'Subscribed'
    : 'Not subscribed';

  const statusColor = pushState.subscribed ? 'text-points' : 'text-tx-3';

  return (
    <div className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-tx">Notifications</h2>
        <span className={`text-[11px] font-semibold ${statusColor}`}>{statusLabel}</span>
      </div>
      {pushState.subscribed && !pushState.vapid_configured && (
        <p className="text-xs text-danger">Server VAPID keys not configured — push will not deliver. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY env vars.</p>
      )}
      {pushState.error && (
        <p className="text-xs text-tx-3">{pushState.error}</p>
      )}

      {!pushState.supported ? (
        <p className="text-xs text-tx-3">Push notifications are not supported in this browser.</p>
      ) : pushState.permissionDenied ? (
        <p className="text-xs text-tx-3">Notification permission was denied. Reset it in your browser/device settings to enable push.</p>
      ) : !pushState.subscribed ? (
        <>
          <button onClick={enableNotifications} className="text-sm text-points border border-points/30 bg-card rounded-card px-3 py-1.5 press-scale">
            Enable notifications
          </button>
          <p className="text-xs text-tx-3">On iOS, notifications only work when the app is added to your home screen. Tap the share button then &ldquo;Add to Home Screen&rdquo; first.</p>
        </>
      ) : (
        <>
          <ToggleRow label="Weekly measurement reminder" checked={pushState.measurement_reminder} onChange={v => updatePrefs({ measurement_reminder: v })} />
          <p className="text-xs text-tx-3 -mt-1">Once a week if no measurement in 7+ days.</p>

          <ToggleRow label="Stale workout alert" checked={pushState.stale_workout} onChange={v => updatePrefs({ stale_workout: v })} />
          <p className="text-xs text-tx-3 -mt-1">Once if a workout is left open from yesterday.</p>

          <ToggleRow label="Food-logging reminder" checked={pushState.food_reminder} onChange={v => updatePrefs({ food_reminder: v })} />
          {pushState.food_reminder && (
            <div className="flex items-center gap-2 -mt-1">
              <span className="text-xs text-tx-3">Remind at</span>
              <input
                type="time"
                value={pushState.food_reminder_time}
                onChange={e => updatePrefs({ food_reminder_time: e.target.value })}
                className="px-2 py-1 rounded-card border border-hair text-sm font-num text-tx bg-card-2"
              />
            </div>
          )}
          <p className="text-xs text-tx-3 -mt-1">Once per day if no food logged. Off by default.</p>

          <ToggleRow label="Sunday goals check-in" checked={pushState.goal_checkin} onChange={v => updatePrefs({ goal_checkin: v })} />
          <p className="text-xs text-tx-3 -mt-1">Sundays at 7 pm, if you haven&rsquo;t checked in that week.</p>

          <div className="flex items-center gap-2 mt-1">
            <button
              onClick={handleTestPush}
              disabled={testResult === 'sending'}
              className="text-sm text-points border border-points/30 bg-card rounded-card px-3 py-1.5 press-scale disabled:opacity-40"
            >
              {testResult === 'sending' ? 'Sending...' : testResult === 'sent' ? 'Sent!' : 'Send test notification'}
            </button>
            {testResult && testResult !== 'sending' && testResult !== 'sent' && (
              <span className="text-xs text-danger">{testResult}</span>
            )}
          </div>

          <button onClick={disableNotifications} className="text-xs text-tx-3 mt-1 press-scale">
            Disable all notifications
          </button>
        </>
      )}

      {/* Diagnostics panel */}
      <button
        onClick={() => { setShowDiag(d => !d); if (!diag) runDiagnostics(); }}
        className="text-xs text-tx-3 mt-2 press-scale"
      >
        {showDiag ? 'Hide diagnostics' : 'Debug push notifications'}
      </button>

      {showDiag && (
        <div className="space-y-1 mt-1 text-[11px] font-mono">
          {!diag ? (
            <p className="text-tx-3">Running checks...</p>
          ) : (
            <>
              <DiagRow label="1. HTTPS / localhost" ok={diag.https} detail={location.protocol} />
              <DiagRow label="2. Standalone (home screen)" ok={diag.standalone} detail={diag.standalone ? 'yes' : 'open via home screen icon'} />
              <DiagRow label="3. ServiceWorker API" ok={diag.swApi} />
              <DiagRow label="4. SW registered" ok={diag.swRegistered} detail={diag.swState || ''} />
              <DiagRow label="5. Notification API" ok={diag.notifApi} detail={`perm: ${diag.notifPerm}`} />
              <DiagRow label="6. PushManager API" ok={diag.pushApi} />
              <DiagRow label="7. Push subscription" ok={diag.pushSub} detail={diag.pushEndpoint || 'none'} />
              <DiagRow label="8. VAPID key (server)" ok={diag.vapidKey} />
              <DiagRow label="9. Server VAPID configured" ok={diag.vapidServer} />
              <DiagRow label="10. Scheduler last run" ok={diag.schedulerLastRun !== 'never' && diag.schedulerLastRun !== 'error'} detail={diag.schedulerLastRun} />
              <button onClick={runDiagnostics} className="text-points press-scale mt-1">Re-run checks</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function DiagRow({ label, ok, detail }) {
  return (
    <div className="flex items-start gap-1.5">
      <span>{ok ? '\u2705' : '\u274C'}</span>
      <span className={ok ? 'text-tx-2' : 'text-danger'}>{label}</span>
      {detail && <span className="text-tx-3 ml-auto text-right truncate max-w-[140px]">{detail}</span>}
    </div>
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function Section({ title, children }) {
  return (
    <div className="bg-card rounded-card p-4 space-y-3 stagger-enter">
      <h2 className="text-sm font-semibold text-tx">{title}</h2>
      {children}
    </div>
  );
}

function Row({ label, value, onChange, type = 'text', step }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <label className="text-sm text-tx-2 flex-1">{label}</label>
      <input
        type={type}
        value={value || ''}
        onChange={e => onChange(e.target.value)}
        step={step}
        className="w-28 px-3 py-1.5 rounded-card border border-hair text-sm text-right font-num text-tx focus:outline-none bg-card-2"
      />
    </div>
  );
}

function ToggleRow({ label, checked, onChange }) {
  return (
    <div className="flex items-center justify-between">
      <label className="text-sm text-tx-2">{label}</label>
      <button
        onClick={() => onChange(!checked)}
        className={`w-10 h-6 rounded-full transition-colors ${checked ? 'bg-points' : 'bg-card-2 border border-hair'}`}
      >
        <div className={`w-4 h-4 rounded-full bg-white shadow transition-transform mx-1 ${checked ? 'translate-x-4' : ''}`} />
      </button>
    </div>
  );
}

function TargetRow({ label, value, onChange, override, onOverride }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="flex-1">
          <label className="text-sm text-tx-2">{label}</label>
          {override ? (
            <span className="ml-2 text-[10px] tint-points text-points px-1.5 py-0.5 rounded">custom</span>
          ) : (
            <span className="ml-2 text-[10px] bg-card-2 text-tx-3 px-1.5 py-0.5 rounded">auto</span>
          )}
        </div>
        <input
          type="number"
          value={value || ''}
          onChange={e => { onChange(e.target.value); onOverride(1); }}
          className="w-24 px-3 py-1.5 rounded-card border border-hair text-sm text-right font-num text-tx focus:outline-none bg-card-2"
        />
      </div>
      {override ? (
        <button onClick={() => onOverride(0)} className="text-[11px] text-points mt-0.5">
          Reset to auto-calculated
        </button>
      ) : null}
    </div>
  );
}
