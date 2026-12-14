export type Activity = {
  days: Record<string, number>;
  projects: Record<string, {name:string; ms:number}>;
};
export const activityKey = 'celsketch.activity.v1';

// Read the old format before filtering unsaved projects.
function readStoredActivity(): Activity {
  try {
    const value = JSON.parse(localStorage.getItem(activityKey) || 'null');
    if (value?.days && value?.projects) return value;
  } catch { /* Local storage may be disabled. */ }
  return {days:{}, projects:{}};
}

export function readActivity(): Activity {
  const data = readStoredActivity();
  // Only subtract legacy time when the day is known without guessing.
  let draftMs = 0;
  for (const id of Object.keys(data.projects)) {
    if (!id.startsWith('draft:')) continue;
    draftMs += data.projects[id].ms;
    delete data.projects[id];
  }
  if (draftMs > 0) {
    const days = Object.keys(data.days);
    if (!Object.keys(data.projects).length) data.days = {};
    else if (days.length === 1) data.days[days[0]] = Math.max(0, data.days[days[0]] - draftMs);
  }
  return data;
}

export function dayKey(date:Date) {
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
}

export function duration(ms:number) {
  const min = Math.floor(ms/60000);
  if (min < 1) return ms > 0 ? '< 1 min' : '0 min';
  return min < 60 ? min+' min' : Math.floor(min/60)+' h '+String(min%60).padStart(2,'0')+' min';
}
