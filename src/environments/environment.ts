/**
 * La API se llama en el mismo origen desde el que se sirve la aplicacion: el
 * nginx del frontend hace de proxy hacia el BFF (ver default.conf). Asi el
 * canal en vivo (SSE, /api/stream/panel) llega entero al navegador; API
 * Gateway en modo HTTP API almacena la respuesta antes de mandarla y corta la
 * conexion a los 30 s, con lo que los eventos nunca llegarian a tiempo.
 * Ademas no hay CORS, porque pagina y API comparten origen.
 */
export const environment = {
  production: true,
  apiUrl: typeof window === 'undefined' ? '' : window.location.origin,
  azure: {
    clientId: '7bcc8174-7f46-4510-b2eb-c52ac3353692',
    tenantId: '05e8b5a7-b9e0-40d2-9d95-1a1ee52e838a',
    apiScope: 'api://7bcc8174-7f46-4510-b2eb-c52ac3353692/access_as_user',
    redirectUri: '/',
  },
};