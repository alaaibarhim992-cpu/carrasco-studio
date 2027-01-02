const KEY = 'carrasco-library-favorites';

export function loadFavorites(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleFavorite(list: string[], id: string): string[] {
  const next = list.includes(id) ? list.filter((v) => v !== id) : [...list, id];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage can be blocked; favorites then last until the app closes
  }
  return next;
}
