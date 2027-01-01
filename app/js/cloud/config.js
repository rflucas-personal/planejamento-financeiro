// Configuração pública da nuvem (client ID e endpoint do Worker não são segredos).
export const CLOUD_CONFIG = {
  clientId: '543986293602-1e4ar88th1s6c9qbp074ugv7o1cb6ibk.apps.googleusercontent.com',
  workerUrl: 'https://planejamento-auth.rflucas-personal.workers.dev',
  scope: 'https://www.googleapis.com/auth/drive.file',
  folderName: 'Planejamento Financeiro',
};

/** Endereço de retorno OAuth: origem + caminho da aplicação, sem query/hash. */
export function cloudRedirectUri(locationLike = globalThis.location) {
  if (!locationLike) return '';
  let path = locationLike.pathname || '/';
  if (path.endsWith('/index.html')) path = path.slice(0, -'index.html'.length);
  if (!path.endsWith('/')) path += '/';
  return `${locationLike.origin}${path}`;
}
