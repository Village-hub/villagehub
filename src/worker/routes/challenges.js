import { currentUkMonthKey, londonMidnights, monthKeyLabel, ukMonthKey } from '../lib/dates.js';
import { challengeProgress } from '../lib/db.js';

function activeGoal(village, month) {
  const goal = JSON.parse(village.challenge_json || 'null');
  return goal?.month === month && ['business', 'group'].includes(goal.kind) &&
    Number.isInteger(goal.target) && goal.target >= 1 && goal.target <= 99 ? goal : null;
}

export function parseChallenge(form) {
  const month = currentUkMonthKey();
  if (form.get('month') !== month) return { error: 'The month has changed. Reload village settings.' };
  const kind = form.get('kind');
  if (kind === 'off') return { goal: null };
  const target = form.get('target');
  if (!['business', 'group'].includes(kind) || !/^[1-9]\d?$/.test(target)) {
    return { error: 'Choose a listing type and a goal between 1 and 99.' };
  }
  return { goal: { month, kind, target: Number(target) } };
}

export function challengeForm(village) {
  const month = currentUkMonthKey();
  const goal = activeGoal(village, month);
  return `<details>
    <summary>Monthly directory challenge - ${goal ? 'active' : 'off'}</summary>
    <p>Choose an optional goal for ${monthKeyLabel(month)}. Each distinct name added this month counts once while published. The goal ends automatically at month end.</p>
    <form method="post" action="/api/manage/villages/${encodeURIComponent(village.slug)}/challenge">
      <input type="hidden" name="month" value="${month}">
      <label>Directory challenge<select name="kind">
        <option value="off">Off</option>
        <option value="group"${goal?.kind === 'group' ? ' selected' : ''}>Add missing clubs and groups</option>
        <option value="business"${goal?.kind === 'business' ? ' selected' : ''}>Add missing businesses</option>
      </select></label>
      <label>Goal for the month<input name="target" type="number" min="1" max="99" required value="${goal?.target ?? 3}"></label>
      <button class="btn btn-green">Save challenge</button>
    </form></details>`;
}

export async function challengeLine(env, village, email, now) {
  const goal = activeGoal(village, ukMonthKey(now));
  if (!goal) return '';
  const days = londonMidnights(goal.month);
  const { total, contributed } = await challengeProgress(env, village.id, goal.kind, days[0], days.at(-1), email);
  const group = goal.kind === 'group';
  const next = total >= goal.target ? 'Goal reached!' :
    `<a href="/submit?kind=${goal.kind}">Suggest a ${group ? 'club or group' : 'business'}</a>`;
  const subject = group ? 'Clubs and groups' : 'Businesses';
  const count = total > goal.target ? `${total} added (goal ${goal.target})` : `${total} of ${goal.target}`;
  return `<div class="village-challenge">
    <div><strong>${monthKeyLabel(goal.month)} challenge</strong> · Add ${subject.toLowerCase()}</div>
    <div class="challenge-progress">
      <progress aria-label="${subject} added this month" value="${Math.min(total, goal.target)}" max="${goal.target}"></progress>
      <strong>${count}</strong>
      <span>${next}</span>
    </div>
    ${contributed ? '<div>Thank you for helping with this challenge.</div>' : ''}
  </div>`;
}
