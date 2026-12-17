// Prueba de carga del catalogo con k6 (https://k6.io). Mismo escenario que
// `dotnet run -c Release --project backend/benchmarks/VentaGamer.Benchmarks -- load`.
//
//   RateLimit__GlobalPermitPerMinute=1000000 (al levantar la API, si no el limitador corta en 60/min)
//   k6 run -e BASE_URL=http://localhost:5050 tools/load/k6-catalogo.js
//
// Umbrales = criterios de aceptacion de desempeño (G05 de la carpeta tecnica): si no se cumplen,
// k6 termina con codigo != 0 y el job de CI falla.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:5050';
const SEARCHES = ['ryzen', 'rtx', 'ddr5', 'fuente', 'gabinete', 'ssd'];

export const options = {
  scenarios: {
    navegacion: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 25 },
        { duration: '40s', target: 50 },
        { duration: '20s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{tipo:listado}': ['p(95)<300'],
    'http_req_duration{tipo:busqueda}': ['p(95)<400'],
    'http_req_duration{tipo:detalle}': ['p(95)<250'],
  },
};

export function setup() {
  const res = http.get(`${BASE}/api/products/21`);
  return { etag: res.headers.Etag || res.headers.ETag };
}

export default function (data) {
  const page = 1 + Math.floor(Math.random() * 4);
  let res = http.get(`${BASE}/api/products?page=${page}&pageSize=12`, { tags: { tipo: 'listado' } });
  check(res, { 'listado 200': (r) => r.status === 200 });

  const term = SEARCHES[Math.floor(Math.random() * SEARCHES.length)];
  res = http.get(`${BASE}/api/products?search=${term}`, { tags: { tipo: 'busqueda' } });
  check(res, { 'busqueda 200': (r) => r.status === 200 });

  res = http.get(`${BASE}/api/products/21`, { headers: { 'If-None-Match': data.etag }, tags: { tipo: 'detalle' } });
  check(res, { 'detalle 304 (ETag)': (r) => r.status === 304 });

  sleep(1);
}
