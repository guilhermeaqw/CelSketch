export type Activity = {
  days: Record<string, number>;
  projects: Record<string, {name:string; ms:number}>;
};
export const activityKey = 'celsketch.activity.v1';

export function readActivity(): Activity {
  try {
    const value = JSON.parse(localStorage.getItem(activityKey) || 'null');
    if (value?.days && value?.projects) return value;
  } catch { /* Local storage may be disabled. */ }
  return {days:{}, projects:{}};
}

export function dayKey(date:Date) {
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
}

export function duration(ms:number) {
  const min = Math.floor(ms/60000);
  if (min < 1) return ms > 0 ? '< 1 min' : '0 min';
  return min < 60 ? min+' min' : Math.floor(min/60)+' h '+String(min%60).padStart(2,'0')+' min';
}
