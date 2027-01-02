import { useState, useEffect, useCallback } from 'react';
import { api } from '../api';
import { MacroBar, PointsRing, CountUp } from '../components/MacroBar';
import ExerciseSheet from '../components/ExerciseSheet';
import SleepSheet from '../components/SleepSheet';
import WeightSheet from '../components/WeightSheet';
import MeasurementSheet from '../components/MeasurementSheet';
import { Link, useNavigate } from 'react-router-dom';
import { SidebarTrigger } from '../components/Sidebar';
import Bell from '../components/Bell';

function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatTodayDate() {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function getWeekStart() {
  const ist = new Date(Date.now() + 330 * 60000);
  const day = ist.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  ist.setUTCDate(ist.getUTCDate() + diff);
  return ist.toISOString().split('T')[0];
}

export default function Dashboard({ onOpenSidebar }) {
  const [data, setData] = useState(null);
  const [weekData, setWeekData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showExercise, setShowExercise] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [showWeight, setShowWeight] = useState(false);
  const [showMeasurement, setShowMeasurement] = useState(false);
  const [dismissedNotifs, setDismissedNotifs] = useState([]);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const [d, w] = await Promise.all([
        api.getDashboard(),
        api.getWeeklySummary(getWeekStart()),
      ]);
      setData(d);
      setWeekData(w);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState />;
  if (!data) return <ErrorState onRetry={load} />;

  const { food_totals, goal, daily_points, weekly_points, threshold, rolling_avg_weight, notifications, rest_day,
    steps, step_target, in_maintenance, maintenance_tdee, maintenance_tdee_source, maintenance_tdee_formula,
    maintenance_tdee_observed, post_maintenance_note } = data;

  const isRestDay = !!rest_day?.is_rest_day;
  // During maintenance, calorie target is the active TDEE (no deficit), respecting source preference
  const calTarget = in_maintenance && maintenance_tdee
    ? Math.round(maintenance_tdee)
    : (isRestDay ? rest_day.calorie_target : (goal?.current_calorie_target || 2240));
  const proTarget = goal?.current_protein_target_g || 180;
  const carbTarget = isRestDay ? rest_day.carb_target : (goal?.current_carb_target_g || 250);
  const fatTarget = goal?.current_fat_target_g || 60;
  const fiberTarget = goal?.current_fiber_target_g || 32;
  const sugarLimit = goal?.current_sugar_limit_g || 50;
  const remaining = Math.max(0, Math.round(threshold - weekly_points));
  const streak = daily_points?.streak || 0;
  const pctWeek = threshold > 0 ? Math.round((weekly_points / threshold) * 100) : 0;

  // Weight trend
  const weightTrendDown = rolling_avg_weight && goal?.goal_weight_kg && rolling_avg_weight > goal.goal_weight_kg;

  // Latest activity
  const latestActivity = daily_points?.breakdown?.length > 0
    ? daily_points.breakdown[daily_points.breakdown.length - 1]
    : null;

  // Week strip data
  const today = new Date(Date.now() + 330 * 60000).toISOString().split('T')[0];
  const byDay = weekData?.by_day || [];
  const dayThreshold = threshold > 0 ? threshold / 7 : 50;

  return (
    <div className="px-4 pb-4">
      {/* Notifications */}
      {notifications?.length > 0 && (
        <div className="mb-3 stagger-enter">
          {notifications.filter(n => !dismissedNotifs.includes(n.type)).map((n, i) => (
            <div key={i} className={`px-4 py-3 rounded-card text-sm text-tx-2 mb-2 flex items-start gap-2 ${
              n.type === 'waist_progress' ? 'tint-fiber border border-fiber/20' :
              n.type === 'check_protein' ? 'tint-cal border border-cal/20' :
              n.type === 'measurement_reminder' ? 'tint-fiber border border-fiber/20' :
              'tint-points border border-points/20'
            }`}>
              <span className="flex-1">{n.message}</span>
              {n.dismissible && (
                <button
                  onClick={() => setDismissedNotifs(d => [...d, n.type])}
                  className="text-tx-3 flex-shrink-0 mt-0.5"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between pt-5 stagger-enter">
        <div>
          <div className="flex items-center gap-2">
            {onOpenSidebar && <SidebarTrigger onClick={onOpenSidebar} dot={false} />}
            <p className="text-xs text-tx-3">{formatTodayDate()}</p>
            <button
              onClick={async () => {
                await api.toggleRestDay();
                load();
              }}
              className="text-[11px] font-bold px-2.5 py-0.5 rounded-full press-scale"
              style={{
                background: isRestDay ? 'var(--accent-surface)' : 'transparent',
                border: isRestDay ? '1px solid var(--points)' : '1px solid var(--hair)',
                color: isRestDay ? 'var(--points)' : 'var(--text-3)',
              }}
            >
              {isRestDay ? 'Rest day ✓' : 'Rest day'}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1">
        {rolling_avg_weight && (
          <button
            onClick={() => navigate('/trends')}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-card rounded-full press-scale whitespace-nowrap"
          >
            <span className="text-sm font-num text-tx-2">{rolling_avg_weight} kg</span>
            <svg className={`w-3.5 h-3.5 text-tx-3 ${weightTrendDown ? '' : 'rotate-180'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
            </svg>
          </button>
        )}
          <Bell />
        </div>
      </div>
      <h1 className="text-[26px] font-bold text-tx pb-5 stagger-enter">{getGreeting()}, Rohan</h1>

      {/* Points ring hero card */}
      <div className="bg-card rounded-card p-5 mb-3 stagger-enter">
        <div className="flex flex-col items-center text-center">
          <PointsRing current={weekly_points} target={threshold} size={220} />

          {/* Percentage pill */}
          <div className="mt-3 flex items-center gap-2">
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-num font-medium text-points tint-points">
              {pctWeek}% there
            </span>
            {streak >= 2 && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs tint-cal text-cal">
                <FlameIcon />
                {streak}-day streak
              </span>
            )}
          </div>

          {/* Week strip */}
          {byDay.length > 0 && (
            <div className="flex gap-3 mt-4">
              {byDay.map((day) => {
                const isToday = day.date === today;
                const completed = day.total >= dayThreshold;
                const isFuture = day.date > today;
                return (
                  <div key={day.date} className="flex flex-col items-center gap-1">
                    {completed ? (
                      <div className="w-7 h-7 rounded-full bg-points flex items-center justify-center">
                        <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    ) : isToday ? (
                      <div className="w-7 h-7 rounded-full border-2 border-points" />
                    ) : (
                      <div className={`w-7 h-7 rounded-full border ${isFuture ? 'border-hair' : 'border-tx-3/30'}`} />
                    )}
                    <span className={`text-[10px] ${isToday ? 'text-points font-medium' : 'text-tx-3'}`}>
                      {['M','T','W','T','F','S','S'][new Date(day.date + 'T12:00:00Z').getUTCDay() === 0 ? 6 : new Date(day.date + 'T12:00:00Z').getUTCDay() - 1]}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Maintenance banner */}
      {in_maintenance && (
        <div className="mb-3 px-4 py-3 rounded-card tint-points border border-points/20 stagger-enter">
          <p className="text-sm font-semibold text-tx">Maintenance: {calTarget.toLocaleString()} kcal — {maintenance_tdee_source === 'observed' ? 'measured' : 'formula'}</p>
          {maintenance_tdee_source === 'observed' && maintenance_tdee_formula && (
            <p className="text-xs text-tx-3 mt-1">Formula estimate: {Math.round(maintenance_tdee_formula).toLocaleString()}. Change which is used in Settings.</p>
          )}
          {maintenance_tdee_source === 'formula' && maintenance_tdee_observed && (
            <p className="text-xs text-tx-3 mt-1">Measured: {Math.round(maintenance_tdee_observed).toLocaleString()}. Change which is used in Settings.</p>
          )}
          {maintenance_tdee_source === 'formula' && !maintenance_tdee_observed && (
            <p className="text-xs text-tx-3 mt-1">No measured TDEE available yet. Holding at formula estimate, not losing.</p>
          )}
        </div>
      )}

      {/* Post-maintenance weight note */}
      {post_maintenance_note && (
        <div className="mb-3 px-4 py-3 rounded-card tint-fiber border border-fiber/20 stagger-enter">
          <p className="text-sm text-tx-2">{post_maintenance_note}</p>
        </div>
      )}

      {/* Steps row */}
      {step_target > 0 && (
        <StepRow steps={steps} target={step_target} onLog={load} />
      )}

      {/* Today's fuel macro card */}
      <div className="bg-card rounded-card p-4 mb-3 stagger-enter">
        <h2 className="text-sm font-semibold text-tx mb-1">{in_maintenance ? 'Maintenance targets' : isRestDay ? 'Rest-day targets' : "Today's fuel"}</h2>
        {isRestDay && !in_maintenance && (
          <p className="text-[12px] text-tx-3 mb-3 rounded-[10px] px-3 py-2" style={{ background: 'var(--accent-surface)' }}>
            Planned adjustment — calories {calTarget.toLocaleString()} and carbs {carbTarget}g while you recover. Back to normal tomorrow.
          </p>
        )}
        {!isRestDay && !in_maintenance && <div className="mb-2" />}
        {in_maintenance && <div className="mb-2" />}
        <div className="space-y-3">
          <MacroBar label="Calories" current={food_totals.calories} target={calTarget} token="cal" unit="kcal" />
          <MacroBar label="Protein" current={food_totals.protein_g} target={proTarget} token="protein" />
          <MacroBar label="Carbs" current={food_totals.carbs_g} target={carbTarget} token="carbs" />
          <MacroBar label="Fat" current={food_totals.fat_g} target={fatTarget} token="fat" />
          <MacroBar label="Fiber" current={food_totals.fiber_g} target={fiberTarget} token="fiber" direction="reach" />
          <MacroBar label="Sugar" current={food_totals.sugar_g} target={sugarLimit} token="sugar" direction="limit" />
        </div>
      </div>

      {/* Quick-log grid */}
      <div className="grid grid-cols-2 gap-3 mb-3 stagger-enter">
        <Link to="/food" className="bg-card rounded-card p-3 flex flex-col items-center gap-2 press-scale">
          <div className="w-[34px] h-[34px] rounded-lg bg-cal flex items-center justify-center">
            <FoodIcon />
          </div>
          <span className="text-xs text-tx-2">Log food</span>
        </Link>
        <button onClick={() => setShowExercise(true)} className="bg-card rounded-card p-3 flex flex-col items-center gap-2 press-scale">
          <div className="w-[34px] h-[34px] rounded-lg bg-protein flex items-center justify-center">
            <ExerciseIcon />
          </div>
          <span className="text-xs text-tx-2">Log workout</span>
        </button>
        <button onClick={() => setShowSleep(true)} className="bg-card rounded-card p-3 flex flex-col items-center gap-2 press-scale">
          <div className="w-[34px] h-[34px] rounded-lg bg-fat flex items-center justify-center">
            <SleepIcon />
          </div>
          <span className="text-xs text-tx-2">Log sleep</span>
        </button>
        <button onClick={() => setShowWeight(true)} className="bg-card rounded-card p-3 flex flex-col items-center gap-2 press-scale">
          <div className="w-[34px] h-[34px] rounded-lg bg-carbs flex items-center justify-center">
            <ScaleIcon />
          </div>
          <span className="text-xs text-tx-2">Log weight</span>
        </button>
        <button onClick={() => setShowMeasurement(true)} className="col-span-2 bg-card rounded-card p-3 flex items-center justify-center gap-2 press-scale">
          <div className="w-[34px] h-[34px] rounded-lg bg-fiber flex items-center justify-center">
            <TapeIcon />
          </div>
          <span className="text-xs text-tx-2">Log measurements</span>
        </button>
      </div>

      {/* Latest activity */}
      {latestActivity && (
        <Link
          to="/food"
          className="block bg-card rounded-card px-4 py-3 stagger-enter press-scale"
        >
          <div className="flex items-center justify-between">
            <div className="flex-1 min-w-0">
              <p className="text-sm text-tx-2 truncate">{latestActivity.reason}</p>
              <p className="text-xs text-points mt-0.5">+{latestActivity.points} pts</p>
            </div>
            <svg className="w-4 h-4 text-tx-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </div>
        </Link>
      )}

      {/* Settings link */}
      <div className="mt-4 stagger-enter">
        <Link to="/settings" className="flex items-center gap-2 text-xs text-tx-3 px-1">
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          Settings
        </Link>
      </div>

      {/* Sheets */}
      <ExerciseSheet open={showExercise} onClose={() => setShowExercise(false)} onLogged={load} />
      <SleepSheet open={showSleep} onClose={() => setShowSleep(false)} onLogged={load} existing={data.sleep_log} />
      <WeightSheet open={showWeight} onClose={() => setShowWeight(false)} onLogged={load} existing={data.weight_log} />
      <MeasurementSheet
        open={showMeasurement}
        onClose={() => setShowMeasurement(false)}
        onLogged={load}
        enableChest={!!goal?.enable_chest_measurement}
        enableHips={!!goal?.enable_hips_measurement}
      />
    </div>
  );
}

function FlameIcon() {
  return (
    <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor">
      <path d="M8 1c.3 0 .5.2.6.4C9.8 4.2 11 5.5 11 7.5c0 .8-.3 1.5-.7 2 .2-.5.2-1 .1-1.5-.2-.8-.7-1.5-1.4-2-.1-.1-.3-.1-.4 0-.7.5-1.2 1.2-1.4 2-.1.5-.1 1 .1 1.5-.4-.5-.7-1.2-.7-2 0-2 1.2-3.3 2.4-6.1 0-.2.2-.4.4-.4z" />
    </svg>
  );
}

function FoodIcon() {
  return (
    <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
    </svg>
  );
}

function ExerciseIcon() {
  return (
    <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12h15m-15 0l3-3m-3 3l3 3m12-6l-3 3m3-3l-3-3" />
    </svg>
  );
}

function SleepIcon() {
  return (
    <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
    </svg>
  );
}

function TapeIcon() {
  return (
    <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 12c0 4.14-3.36 7.5-7.5 7.5S4.5 16.14 4.5 12 7.86 4.5 12 4.5s7.5 3.36 7.5 7.5zm0 0h-3m-1.5-3v6" />
    </svg>
  );
}

function ScaleIcon() {
  return (
    <svg className="w-4.5 h-4.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3" />
    </svg>
  );
}

function StepRow({ steps, target, onLog }) {
  const [showInput, setShowInput] = useState(false);
  const [val, setVal] = useState(steps || '');

  async function handleSave() {
    const s = parseInt(val) || 0;
    await api.logSteps({ steps: s });
    setShowInput(false);
    onLog();
  }

  const pct = target > 0 ? Math.min(100, Math.round((steps / target) * 100)) : 0;
  const hit = steps >= target;

  if (showInput) {
    return (
      <div className="bg-card rounded-card p-4 mb-3 stagger-enter">
        <div className="flex items-center gap-3">
          <input
            type="number"
            value={val}
            onChange={e => setVal(e.target.value)}
            placeholder="Steps today"
            className="flex-1 px-3 py-2 rounded-card border border-hair text-sm font-num text-tx bg-card-2"
            autoFocus
          />
          <button onClick={handleSave} className="px-4 py-2 rounded-card bg-points text-white text-sm press-scale">
            Save
          </button>
          <button onClick={() => setShowInput(false)} className="text-tx-3 text-sm">Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <button onClick={() => { setVal(steps || ''); setShowInput(true); }} className="w-full bg-card rounded-card p-4 mb-3 stagger-enter press-scale text-left">
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2">
          <StepIcon />
          <span className="text-sm text-tx-2">Steps</span>
        </div>
        <span className={`text-sm font-num ${hit ? 'text-points' : 'text-tx-2'}`}>
          {steps > 0 ? steps.toLocaleString() : '—'} / {target.toLocaleString()}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-card-2 overflow-hidden">
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${pct}%`,
            background: hit ? 'var(--points)' : 'var(--drinks, var(--text-3))',
          }}
        />
      </div>
    </button>
  );
}

function StepIcon() {
  return (
    <svg className="w-4 h-4 text-tx-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
    </svg>
  );
}

function LoadingState() {
  return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <div className="w-7 h-7 border-2 border-hair border-t-points rounded-full animate-spin" />
    </div>
  );
}

function ErrorState({ onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center h-64 gap-3 px-8 text-center">
      <p className="text-sm text-tx-2">Couldn't load dashboard</p>
      <button onClick={onRetry} className="text-sm text-points">Try again</button>
    </div>
  );
}
