import { Provider, signal } from '@angular/core';
import { Subject } from 'rxjs';

import { ActividadEnVivo, AlertaSla, EnVivoService } from '../app/core/http/en-vivo.service';

/**
 * Doble del canal en vivo para las pruebas: no abre ninguna conexion y deja
 * emitir eventos a mano con actividad.next(...) y alertas.next(...).
 */
export function enVivoDePrueba() {
  const actividad = new Subject<ActividadEnVivo>();
  const alertas = new Subject<AlertaSla>();
  const doble = {
    actividad$: actividad.asObservable(),
    alertas$: alertas.asObservable(),
    estado: signal('conectado'),
  };
  const proveedor: Provider = { provide: EnVivoService, useValue: doble };
  return { actividad, alertas, proveedor };
}
