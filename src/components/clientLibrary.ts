export const libraryKey = 'celsketch_library_v1';
export type Client = { id: string; name: string };
export type Library = { clients: Client[]; projects: Record<string, string> };
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function readLibrary(): Library {
  const raw = localStorage.getItem(libraryKey);
  if (!raw) return { clients: [], projects: {} };
  const data = JSON.parse(raw);
  if (!Array.isArray(data?.clients) || !data.clients.every((c: Client) =>
    typeof c?.id === 'string' && typeof c.name === 'string') ||
    !data.projects || typeof data.projects !== 'object' || Array.isArray(data.projects) ||
    !Object.values(data.projects).every(id => typeof id === 'string')) {
    throw Error('Não foi possível ler as pastas salvas.');
  }
  return data;
}

export type Action =
  | { kind: 'sync' }
  | { kind: 'forget'; path: string }
  | { kind: 'create' | 'rename'; id: string; name: string }
  | { kind: 'remove'; id: string }
  | { kind: 'move'; id: string; path: string };

export function updateLibrary(data: Library, paths: string[], action: Action): Library {
  let { clients, projects } = data;
  const missing = paths.filter(path => !Object.prototype.hasOwnProperty.call(projects, path));
  if (missing.length) projects = { ...projects, ...Object.fromEntries(missing.map(path => [path, ''])) };
  if (action.kind === 'forget') {
    const copy = { ...projects };
    delete copy[action.path];
    return {clients, projects:copy};
  }
  if (action.kind !== 'sync') {
    const { id, kind } = action;
    if (kind !== 'create' && id && !clients.some(c => c.id === id)) throw Error('A pasta não existe mais.');
    if (kind === 'move') {
      projects = { ...projects, [action.path]: id };
    } else if (kind === 'remove') {
      clients = clients.filter(c => c.id !== id);
      projects = Object.fromEntries(Object.entries(projects).map(([path, folder]) => [path, folder === id ? '' : folder]));
    } else {
      const name = action.name.trim();
      if (!normalize(name)) throw Error('Informe o nome do cliente.');
      if (clients.some(c => c.id !== id && normalize(c.name) === normalize(name))) {
        throw Error('Já existe uma pasta com esse nome.');
      }
      clients = kind === 'create' ? [...clients, { id, name }] : clients.map(c => c.id === id ? { id, name } : c);
      clients.sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));
    }
  }
  return clients === data.clients && projects === data.projects ? data : { clients, projects };
}
