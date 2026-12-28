import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

// Carpetas que nunca deben servirse como archivos estáticos (dev, preview o build servido por Vite).
const privateDirectories = new Set(['reportes_historicos', '.review', 'test-results', 'playwright-report', '.kilo']);

function normalizeSegment(segment: string) {
  // Windows ignora puntos/espacios finales y admite flujos alternativos (archivo::$DATA).
  return segment.toLowerCase().replace(/[. ]+$/g, '').replace(/:\$data$/i, '').replace(/:.*$/, '');
}

export function isPrivateRequestPath(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  let pathname = rawUrl.split(/[?#]/, 1)[0].replace(/\\/g, '/');
  for (let attempt = 0; attempt < 3; attempt++) {
    let decoded: string;
    try { decoded = decodeURIComponent(pathname); } catch { break; }
    if (decoded === pathname) break;
    pathname = decoded;
  }
  const segments = pathname.split('/').map(normalizeSegment);
  return segments.some(segment => privateDirectories.has(segment));
}

export function privatePathsPlugin(): Plugin {
  const guard = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    if (isPrivateRequestPath(request.url)) {
      response.statusCode = 403;
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      response.end('Acceso no disponible');
      return;
    }
    next();
  };
  return {
    name: 'block-private-paths',
    configureServer(server) { server.middlewares.use(guard); },
    configurePreviewServer(server) { server.middlewares.use(guard); },
  };
}
