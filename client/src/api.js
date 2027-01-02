const BASE = '/api';

async function req(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('auth-required'));
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const api = {
  // Auth
  authStatus: () => req('GET', '/auth/status'),
  login: (password) => req('POST', '/auth/login', { password }),
  logout: () => req('POST', '/auth/logout', {}),

  // Money
  moneyMonth: (month) => req('GET', `/money/month${month ? `?month=${month}` : ''}`),
  moneyTransactions: (month) => req('GET', `/money/transactions${month ? `?month=${month}` : ''}`),
  moneyReview: () => req('GET', '/money/review'),
  moneyCategorise: (id, category) => req('POST', `/money/review/${id}/category`, { category }),
  moneyRecurring: () => req('GET', '/money/recurring'),
  moneySavings: (month) => req('GET', `/money/savings${month ? `?month=${month}` : ''}`),
  moneySettings: () => req('GET', '/money/settings'),
  saveMoneySettings: (s) => req('PUT', '/money/settings', s),

  // Goals
  getYear: () => req('GET', '/year'),
  saveYear: (plan, rev) => req('PUT', '/year', { plan, rev }),

  // Dashboard
  getDashboard: () => req('GET', '/dashboard'),

  // Foods
  searchFoods: (q, categories) => req('GET', `/foods?${new URLSearchParams({ ...(q && { q }), ...(categories && { categories }) })}`),
  getRecents: (categories) => req('GET', `/foods/recents?${new URLSearchParams({ ...(categories && { categories }) })}`),
  getFavorites: (categories) => req('GET', `/foods/favorites?${new URLSearchParams({ ...(categories && { categories }) })}`),
  getFood: (id) => req('GET', `/foods/${id}`),
  addCustomFood: (food) => req('POST', '/foods', food),
  updateFood: (id, food) => req('PUT', `/foods/${id}`, food),
  toggleFavorite: (id) => req('PATCH', `/foods/${id}/favorite`),
  deleteFood: (id) => req('DELETE', `/foods/${id}`),

  // Saved meals
  getSavedMeals: () => req('GET', '/saved-meals'),
  createSavedMeal: (meal) => req('POST', '/saved-meals', meal),
  recomputeSavedMeal: (id) => req('PUT', `/saved-meals/${id}/recompute`),
  deleteSavedMeal: (id) => req('DELETE', `/saved-meals/${id}`),

  // Food logs
  getFoodLogs: (date) => req('GET', `/food-logs?${new URLSearchParams({ ...(date && { date }) })}`),
  logFood: (entry) => req('POST', '/food-logs', entry),
  parseFoodText: (text) => req('POST', '/food-logs/parse', { text }),
  estimateMeal: (payload) => req('POST', '/food-logs/estimate', payload),
  estimateStatus: () => req('GET', '/food-logs/estimate/status'),
  copyYesterday: (meal_type, date) => req('POST', '/food-logs/copy-yesterday', { meal_type, ...(date && { date }) }),
  updateFoodLog: (id, data) => req('PUT', `/food-logs/${id}`, data),
  deleteFoodLog: (id) => req('DELETE', `/food-logs/${id}`),

  // Exercise logs
  getExerciseLogs: (date) => req('GET', `/exercise-logs?${new URLSearchParams({ ...(date && { date }) })}`),
  logExercise: (entry) => req('POST', '/exercise-logs', entry),
  updateExerciseLog: (id, patch) => req('PATCH', `/exercise-logs/${id}`, patch),
  deleteExerciseLog: (id) => req('DELETE', `/exercise-logs/${id}`),

  // Sleep logs
  getSleepLog: (date) => req('GET', `/sleep-logs?${new URLSearchParams({ ...(date && { date }) })}`),
  logSleep: (entry) => req('POST', '/sleep-logs', entry),
  updateSleepLog: (id, data) => req('PUT', `/sleep-logs/${id}`, data),
  deleteSleepLog: (id) => req('DELETE', `/sleep-logs/${id}`),

  // Weight logs
  getWeightLogs: (limit) => req('GET', `/weight-logs?${new URLSearchParams({ ...(limit && { limit }) })}`),
  getWeightToday: () => req('GET', '/weight-logs/today'),
  getRollingAvg: () => req('GET', '/weight-logs/rolling-average'),
  getPreviousWeight: (date) => req('GET', `/weight-logs/previous?${new URLSearchParams({ ...(date && { date }) })}`),
  logWeight: (entry) => req('POST', '/weight-logs', entry),
  updateWeightLog: (id, data) => req('PUT', `/weight-logs/${id}`, data),
  deleteWeightLog: (id) => req('DELETE', `/weight-logs/${id}`),

  // Points
  getDailyPoints: (date) => req('GET', `/points/daily?${new URLSearchParams({ ...(date && { date }) })}`),
  getWeeklyPoints: (weekStart) => req('GET', `/points/weekly?${new URLSearchParams({ ...(weekStart && { weekStart }) })}`),

  // Weekly summary
  getWeeklySummary: (weekStart) => req('GET', `/weekly-summary?${new URLSearchParams({ ...(weekStart && { weekStart }) })}`),

  // Goal
  getGoal: () => req('GET', '/goal'),
  updateGoal: (data) => req('PUT', '/goal', data),
  recalculateMacros: () => req('POST', '/goal/recalculate'),

  // Suggestions
  getSuggestions: (date, force) => req('GET', `/suggestions?${new URLSearchParams({ ...(date && { date }), ...(force && { force: 'true' }) })}`),

  // Measurements
  getMeasurement: (date) => req('GET', `/measurements?${new URLSearchParams({ ...(date && { date }) })}`),
  getMeasurementTrend: (days) => req('GET', `/measurements/trend?${new URLSearchParams({ ...(days && { days }) })}`),
  getPreviousMeasurement: (date) => req('GET', `/measurements/previous?${new URLSearchParams({ ...(date && { date }) })}`),
  logMeasurement: (data) => req('POST', '/measurements', data),
  updateMeasurement: (id, data) => req('PUT', `/measurements/${id}`, data),
  deleteMeasurement: (id) => req('DELETE', `/measurements/${id}`),

  // Planning
  getPlanning: () => req('GET', '/planning'),

  // Trends
  getWeightTrend: (days) => req('GET', `/trends/weight?${new URLSearchParams({ ...(days && { days }) })}`),
  getMacroTrend: (days) => req('GET', `/trends/macros?${new URLSearchParams({ ...(days && { days }) })}`),
  getPointsTrend: (weeks) => req('GET', `/trends/points?${new URLSearchParams({ ...(weeks && { weeks }) })}`),
  getHistoryDay: (date) => req('GET', `/trends/history/${date}`),

  // Training
  getTraining: (pendingExerciseIds) => {
    const params = pendingExerciseIds?.length ? `?pending_exercises=${pendingExerciseIds.join(',')}` : '';
    return req('GET', `/training${params}`);
  },
  startSession: () => req('POST', '/training/sessions'),
  getSession: (id) => req('GET', `/training/sessions/${id}`),
  logSet: (sessionId, data) => req('POST', `/training/sessions/${sessionId}/sets`, data),
  deleteSet: (sessionId, setId) => req('DELETE', `/training/sessions/${sessionId}/sets/${setId}`),
  backfillSet: (sessionId, data) => req('POST', `/training/sessions/${sessionId}/backfill`, data),
  swapExercise: (sessionId, data) => req('POST', `/training/sessions/${sessionId}/swap`, data),
  completeSession: (sessionId, duration_min) => req('POST', `/training/sessions/${sessionId}/complete`, { duration_min }),
  getExercises: () => req('GET', '/training/exercises'),
  getExercise: (id) => req('GET', `/training/exercises/${id}`),
  getExerciseHistory: (id) => req('GET', `/training/exercises/${id}/history`),
  getVolumeSummary: () => req('GET', '/training/volume'),
  checkDuplicate: (type, date) => req('GET', `/training/check-duplicate?${new URLSearchParams({ type, ...(date && { date }) })}`),

  // Variation refresh
  acceptRefresh: () => req('POST', '/training/refresh'),
  snoozeRefresh: () => req('POST', '/training/refresh/snooze'),

  // Equipment
  getEquipment: () => req('GET', '/training/equipment'),
  updateEquipment: (availability) => req('PUT', '/training/equipment', { availability }),

  // Session cardio
  addSessionCardio: (sessionId, data) => req('POST', `/training/sessions/${sessionId}/cardio`, data),
  removeSessionCardio: (sessionId, cardioId) => req('DELETE', `/training/sessions/${sessionId}/cardio/${cardioId}`),
  getSessionCardio: (sessionId) => req('GET', `/training/sessions/${sessionId}/cardio`),

  // Smith bar weight & load entry
  setSmithBarWeight: (weight_kg) => req('POST', '/training/smith-bar-weight', { weight_kg }),
  confirmLoadEntry: () => req('POST', '/training/load-entry-confirm'),

  // Knee block
  setKneeBlock: (active) => req('POST', '/training/knee-block', { active }),
  snoozeKneeBlock: () => req('POST', '/training/knee-block/snooze'),

  // Rotation queue
  getRotation: () => req('GET', '/training/rotation'),

  // Cancel session
  cancelSession: (sessionId) => req('DELETE', `/training/sessions/${sessionId}`),

  // Rest days
  getRestDay: (date) => req('GET', `/rest-days?${new URLSearchParams({ ...(date && { date }) })}`),
  toggleRestDay: (date) => req('POST', '/rest-days/toggle', { date }),

  // Bank
  getBank: () => req('GET', '/bank'),
  creditBank: (week_start) => req('POST', '/bank/credit', { week_start }),
  purchaseFromBank: (data) => req('POST', '/bank/purchase', data),
  getWishlist: () => req('GET', '/bank/wishlist'),
  addWishlistItem: (data) => req('POST', '/bank/wishlist', data),
  updateWishlistItem: (id, data) => req('PUT', `/bank/wishlist/${id}`, data),
  deleteWishlistItem: (id) => req('DELETE', `/bank/wishlist/${id}`),

  // Notifications
  getNotifications: () => req('GET', '/notifications'),
  getUnread: () => req('GET', '/notifications/unread'),
  markRead: (body) => req('POST', '/notifications/read', body),
  getNotificationSettings: () => req('GET', '/notifications/settings'),
  saveNotificationSettings: (s) => req('PUT', '/notifications/settings', s),

  // Push devices
  getVapidKey: () => req('GET', '/push/vapid-key'),
  subscribePush: (data) => req('POST', '/push/subscribe', data),
  unsubscribePush: (data) => req('POST', '/push/unsubscribe', data),
  getPushStatus: (endpoint) => req('GET', `/push/status?${new URLSearchParams({ endpoint })}`),
  testPush: (endpoint) => req('POST', '/push/test', { endpoint }),
  getSchedulerStatus: () => req('GET', '/push/scheduler-status'),

  // Steps
  getSteps: (date) => req('GET', `/steps?${new URLSearchParams({ ...(date && { date }) })}`),
  logSteps: (data) => req('POST', '/steps', data),
  updateSteps: (data) => req('PUT', '/steps', data),
  deleteSteps: (date) => req('DELETE', `/steps?${new URLSearchParams({ ...(date && { date }) })}`),
  getStepWeeklyAvg: (weeks) => req('GET', `/steps/weekly-avg?${new URLSearchParams({ ...(weeks && { weeks }) })}`),

  // TDEE management
  getTDEEHistory: () => req('GET', '/goal/tdee-history'),
  acceptTDEE: () => req('POST', '/goal/accept-tdee'),
  dismissTDEE: () => req('POST', '/goal/dismiss-tdee'),

  // Recipes (Cook module)
  getRecipes: (params) => req('GET', `/recipes?${new URLSearchParams(params || {})}`),
  getRecipe: (id) => req('GET', `/recipes/${id}`),
  createRecipe: (data) => req('POST', '/recipes', data),
  updateRecipe: (id, data) => req('PUT', `/recipes/${id}`, data),
  deleteRecipe: (id) => req('DELETE', `/recipes/${id}`),
  toggleRecipeFavourite: (id) => req('POST', `/recipes/${id}/favourite`),
  hideRecipe: (id) => req('POST', `/recipes/${id}/hide`),
  duplicateRecipe: (id) => req('POST', `/recipes/${id}/duplicate`),

  // Recipe batches
  getBatches: () => req('GET', '/recipes/batches/all'),
  createBatch: (data) => req('POST', '/recipes/batches', data),
  updateBatch: (id, data) => req('PUT', `/recipes/batches/${id}`, data),

  // Recipe portion logging
  logPortion: (data) => req('POST', '/recipes/log-portion', data),
  searchRecipesForFoodLog: (q) => req('GET', `/recipes/search/for-food-log?${new URLSearchParams({ ...(q && { q }) })}`),

  // Version
  getVersion: () => req('GET', '/version'),
};
