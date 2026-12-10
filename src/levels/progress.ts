const KEY = "pixel-logic-levels-v1";
const VERSION = 1;

interface ProgressPayload {
  version: number;
  completed: string[];
}

function read(): ProgressPayload {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { version: VERSION, completed: [] };
    const data = JSON.parse(raw) as Partial<ProgressPayload>;
    const completed = Array.isArray(data.completed)
      ? data.completed.filter((id): id is string => typeof id === "string")
      : [];
    return { version: VERSION, completed: [...new Set(completed)] };
  } catch {
    return { version: VERSION, completed: [] };
  }
}

function write(p: ProgressPayload): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function loadLevelProgress(): Set<string> {
  return new Set(read().completed);
}

export function markLevelCompleted(id: string): Set<string> {
  const p = read();
  if (!p.completed.includes(id)) {
    p.completed.push(id);
    write(p);
  }
  return new Set(p.completed);
}

export function resetLevelProgress(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
