import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ApiService } from '../../core/http/api.service';
import type { Tecnico } from './tecnicos/tecnicos.service';

export type EstadoOrden =
  | 'CREADA'
  | 'ASIGNADA'
  | 'EN_DESPLAZAMIENTO'
  | 'EN_EJECUCION'
  | 'POR_REASIGNAR'
  | 'CERRADA'
  | 'CANCELADA';

export interface Orden {
  id: number;
  servicioId: number;
  estado: EstadoOrden;
  /** Nombre del tecnico asignado. */
  asignadoA: string | null;
  comentarios: string | null;
  fechaCreacion: string;
  fechaActualizacion: string | null;
  tecnicoId?: number | null;
  creadorId?: string | null;
  /**
   * Version de la orden. Se devuelve al cambiarla: si otra persona la
   * modifico entretanto, el backend responde 409 en vez de pisar su cambio.
   */
  version?: number | null;
}

/** Un paso del historial de la orden (creacion, asignacion o cambio de estado). */
export interface CambioDeEstado {
  estadoAnterior: EstadoOrden | null;
  estadoNuevo: EstadoOrden;
  autorId: string | null;
  autorNombre: string | null;
  comentario: string | null;
  fecha: string;
}

/** GET /api/workorders/{id}: la orden y su historial. */
export interface OrdenDetalle {
  orden: Orden;
  historial: CambioDeEstado[];
}

/** Lo que ve el TECNICO: su ficha y sus ordenes. */
export interface MisOrdenes {
  tecnico: Tecnico;
  ordenes: Orden[];
}

export interface NuevaOrden {
  servicioId: number;
  comentarios: string | null;
}

/** Ciclo de vida del caso, en orden. */
export const ESTADOS: EstadoOrden[] = [
  'CREADA',
  'ASIGNADA',
  'EN_DESPLAZAMIENTO',
  'EN_EJECUCION',
  'POR_REASIGNAR',
  'CERRADA',
  'CANCELADA',
];

/** Nombre legible de cada estado. */
export const NOMBRE_ESTADO: Record<EstadoOrden, string> = {
  CREADA: 'Creada',
  ASIGNADA: 'Asignada',
  EN_DESPLAZAMIENTO: 'En desplazamiento',
  EN_EJECUCION: 'En ejecución',
  POR_REASIGNAR: 'Por reasignar',
  CERRADA: 'Cerrada',
  CANCELADA: 'Cancelada',
};

/**
 * Nombre de los tipos de evento (auditoria, avisos). Son los estados mas
 * INICIADA, el nombre anterior de EN_EJECUCION, que sigue en eventos antiguos.
 */
export const NOMBRE_TIPO_EVENTO: Record<string, string | undefined> = {
  ...NOMBRE_ESTADO,
  INICIADA: 'En ejecución',
  USUARIO_CREADO: 'Usuario creado',
  USUARIO_ACTIVADO: 'Usuario activado',
  USUARIO_DESACTIVADO: 'Usuario desactivado',
  USUARIO_ROL_CAMBIADO: 'Rol cambiado',
};

/** Tipos de evento que se pueden filtrar en auditoria. */
export const TIPOS_DE_EVENTO: string[] = [
  ...ESTADOS,
  'USUARIO_CREADO',
  'USUARIO_ACTIVADO',
  'USUARIO_DESACTIVADO',
  'USUARIO_ROL_CAMBIADO',
];

/**
 * Cambios de estado que ofrece el menu, igual que los valida el backend.
 * ASIGNADA no esta: se logra asignando un tecnico (boton aparte). Tampoco
 * POR_REASIGNAR: se llega liberando la orden, con un motivo.
 */
export const TRANSICIONES: Record<EstadoOrden, EstadoOrden[]> = {
  CREADA: ['CANCELADA'],
  ASIGNADA: ['EN_DESPLAZAMIENTO', 'CANCELADA'],
  EN_DESPLAZAMIENTO: ['EN_EJECUCION', 'CANCELADA'],
  EN_EJECUCION: ['CERRADA', 'CANCELADA'],
  POR_REASIGNAR: ['CANCELADA'],
  CERRADA: [],
  CANCELADA: [],
};

export const ESTADOS_ABIERTOS: EstadoOrden[] = [
  'CREADA',
  'ASIGNADA',
  'EN_DESPLAZAMIENTO',
  'EN_EJECUCION',
  'POR_REASIGNAR',
];

/**
 * El siguiente paso que marca el TECNICO en terreno, con el texto del boton.
 * null si la orden ya no tiene nada que hacer de su lado.
 */
export function pasoDelTecnico(estado: EstadoOrden): { destino: EstadoOrden; accion: string; icono: string } | null {
  switch (estado) {
    case 'ASIGNADA':
      return { destino: 'EN_DESPLAZAMIENTO', accion: 'Salir a terreno', icono: 'directions_car' };
    case 'EN_DESPLAZAMIENTO':
      return { destino: 'EN_EJECUCION', accion: 'Iniciar trabajo', icono: 'build' };
    case 'EN_EJECUCION':
      return { destino: 'CERRADA', accion: 'Cerrar orden', icono: 'task_alt' };
    default:
      return null;
  }
}

/**
 * Se puede asignar o reasignar tecnico mientras no este trabajando: tambien
 * con el tecnico en camino (por ejemplo, si avisa que no llega) y cuando la
 * orden quedo POR_REASIGNAR. Con la orden EN_EJECUCION primero hay que liberarla.
 */
export function admiteAsignacion(estado: EstadoOrden): boolean {
  return (
    estado === 'CREADA' ||
    estado === 'ASIGNADA' ||
    estado === 'EN_DESPLAZAMIENTO' ||
    estado === 'POR_REASIGNAR'
  );
}

/** Ya tiene tecnico: reasignar en vez de asignar. */
export function esReasignacion(estado: EstadoOrden): boolean {
  return estado === 'ASIGNADA' || estado === 'EN_DESPLAZAMIENTO';
}

/** El tecnico a cargo (o el supervisor) puede liberarla si no puede seguir. */
export function admiteLiberacion(estado: EstadoOrden): boolean {
  return estado === 'ASIGNADA' || estado === 'EN_DESPLAZAMIENTO' || estado === 'EN_EJECUCION';
}

/**
 * El tecnico a cargo cancela su orden por una emergencia en terreno, siempre
 * con motivo. Si el trabajo se puede hacer pero no por el, lo correcto es
 * liberarla para que la tome otro.
 */
export function tecnicoPuedeCancelar(estado: EstadoOrden): boolean {
  return admiteLiberacion(estado);
}

/** El cliente cancela su orden solo mientras nadie va en camino. */
export function clientePuedeCancelar(estado: EstadoOrden): boolean {
  return estado === 'CREADA' || estado === 'ASIGNADA' || estado === 'POR_REASIGNAR';
}

/**
 * Entrada del frontend a las ordenes de trabajo. Siempre a traves del BFF
 * (/api/workorders), que valida el token y propaga la empresa.
 */
@Injectable({ providedIn: 'root' })
export class OrdenesService {
  private api = inject(ApiService);

  listar(): Observable<Orden[]> {
    return this.api.get<Orden[]>('api/workorders');
  }

  crear(orden: NuevaOrden): Observable<Orden> {
    return this.api.post<Orden>('api/workorders', orden);
  }

  /**
   * PUT /api/workorders/{id}/status con {status}, como pide el caso. El
   * comentario es opcional y queda en el historial; la version, si se pasa,
   * hace que el backend rechace el cambio (409) si la orden cambio entretanto.
   */
  cambiarEstado(
    id: number,
    nuevoEstado: EstadoOrden,
    comentario?: string | null,
    version?: number | null,
  ): Observable<Orden> {
    const nota = comentario?.trim();
    return this.api.put<Orden>(`api/workorders/${id}/status`, {
      status: nuevoEstado,
      ...(nota ? { comentario: nota } : {}),
      ...(version != null ? { version } : {}),
    });
  }

  /** El tecnico no puede seguir: la orden queda POR_REASIGNAR con el motivo. */
  liberar(id: number, motivo: string, version?: number | null): Observable<Orden> {
    return this.api.put<Orden>(`api/workorders/${id}/liberacion`, {
      motivo: motivo.trim(),
      ...(version != null ? { version } : {}),
    });
  }

  /** La orden con su historial de estados y comentarios. */
  detalle(id: number): Observable<OrdenDetalle> {
    return this.api.get<OrdenDetalle>(`api/workorders/${id}`);
  }

  /** Rol TECNICO: su ficha y las ordenes que tiene asignadas. */
  misOrdenes(): Observable<MisOrdenes> {
    return this.api.get<MisOrdenes>('api/workorders/mias');
  }

  /** El supervisor asigna (o reasigna) un tecnico: la orden pasa a ASIGNADA. */
  asignarTecnico(
    id: number,
    tecnicoId: number,
    comentario?: string | null,
    version?: number | null,
  ): Observable<Orden> {
    const nota = comentario?.trim();
    return this.api.put<Orden>(`api/workorders/${id}/asignacion`, {
      tecnicoId,
      ...(nota ? { comentario: nota } : {}),
      ...(version != null ? { version } : {}),
    });
  }
}

/** Mensaje para la persona a partir de un error del servicio de ordenes. */
export function mensajeOrdenes(error: unknown, accion: string): string {
  if (error instanceof HttpErrorResponse) {
    const cuerpo = error.error as { mensaje?: string; message?: string; codigo?: string } | null;
    const detalle = (cuerpo?.mensaje ?? cuerpo?.message ?? '').trim();
    if (error.status === 0) return 'No hay conexión con el servidor.';
    if (error.status === 400) return detalle || 'Los datos de la orden no son válidos.';
    if (error.status === 403) return detalle || 'Tu rol no permite esta acción.';
    if (error.status === 404) return detalle || 'La orden no existe en tu empresa.';
    if (error.status === 409 && esConflictoDeVersion(error)) {
      return detalle || 'Otra persona modificó esta orden mientras la revisabas. Se actualizó con sus datos.';
    }
    if (error.status === 409) return detalle || 'El cambio no es válido para el estado actual de la orden.';
    if (error.status === 503) return 'El servicio de órdenes no está disponible en este momento.';
    if (detalle) return detalle;
  }
  return `No se pudo ${accion}.`;
}

/** 409 porque la orden cambio mientras la persona la tenia abierta (no por una regla de negocio). */
export function esConflictoDeVersion(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) return false;
  const codigo = (error.error as { codigo?: string } | null)?.codigo;
  return codigo === 'MODIFICADA_POR_OTRO' || (codigo === 'CONFLICTO' && /cambio mientras/i.test(error.error?.mensaje ?? ''));
}
