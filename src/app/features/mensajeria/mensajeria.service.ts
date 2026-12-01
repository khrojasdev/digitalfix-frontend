import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ApiService } from '../../core/http/api.service';

// --- Kafka (ms-digitalfix-kafkaadmin por /api/admin/kafka) ---

export interface Broker { id: number; host: string; puerto: number; rack: string | null; }
export interface Cluster { clusterId: string; controlador: number | null; brokers: Broker[]; }

export interface ResumenTopico {
  nombre: string;
  particiones: number;
  replicas: number;
  interno: boolean;
  protegido: boolean;
  mensajes: number;
  subReplicado: boolean;
}

export interface Particion {
  numero: number;
  lider: number | null;
  replicas: number[];
  enSincronia: number[];
  offsetInicio: number;
  offsetFin: number;
  mensajes: number;
  subReplicada: boolean;
}

export interface ConfiguracionTopico { nombre: string; valor: string | null; origen: string; porDefecto: boolean; soloLectura: boolean; }

export interface DetalleTopico {
  nombre: string;
  interno: boolean;
  protegido: boolean;
  replicas: number;
  particiones: Particion[];
  configuraciones: ConfiguracionTopico[];
  gruposQueLoLeen: string[];
}

export interface NuevoTopico {
  nombre: string;
  particiones: number;
  replicas: number;
  configuraciones: Record<string, string>;
}

export interface ResumenGrupo { grupo: string; estado: string; simple: boolean; }
export interface Miembro { consumidor: string; cliente: string; host: string; particiones: string[]; }
export interface OffsetDeParticion {
  topico: string;
  particion: number;
  offsetConfirmado: number | null;
  offsetFin: number;
  lag: number | null;
  consumidor: string | null;
}
export interface DetalleGrupo {
  grupo: string;
  estado: string;
  asignador: string;
  coordinador: number | null;
  miembros: Miembro[];
  offsets: OffsetDeParticion[];
  lagTotal: number;
  lagPorTopico: Record<string, number>;
}

// --- RabbitMQ (ms-digitalfix-rabbitadmin por /api/admin/rabbitmq) ---

export interface EstadoCola {
  nombre: string;
  servicio: string;
  existe: boolean;
  mensajes: number;
  consumidores: number;
  dlq: string;
  dlqExiste: boolean;
  mensajesMuertos: number;
}

export interface MensajeEnCola {
  posicion: number;
  cuerpo: string;
  colaOriginal: string | null;
  exchangeOriginal: string | null;
  routingKeyOriginal: string | null;
  motivo: string | null;
  veces: number;
  reprocesos: number;
}

export interface ResultadoReproceso { dlq: string; reprocesados: number; sinDestino: number; porDestino: Record<string, number>; }

const KAFKA = 'api/admin/kafka';
const RABBIT = 'api/admin/rabbitmq';
const DIA_MS = 24 * 60 * 60 * 1000;

/** Administracion de la mensajeria (solo ADMIN), a traves del BFF. */
@Injectable({ providedIn: 'root' })
export class MensajeriaService {
  private api = inject(ApiService);

  cluster(): Observable<Cluster> {
    return this.api.get<Cluster>(`${KAFKA}/cluster`);
  }

  topicos(): Observable<ResumenTopico[]> {
    return this.api.get<ResumenTopico[]>(`${KAFKA}/topics`);
  }

  topico(nombre: string): Observable<DetalleTopico> {
    return this.api.get<DetalleTopico>(`${KAFKA}/topics/${encodeURIComponent(nombre)}`);
  }

  crearTopico(t: NuevoTopico): Observable<DetalleTopico> {
    return this.api.post<DetalleTopico>(`${KAFKA}/topics`, t);
  }

  cambiarRetencion(nombre: string, dias: number): Observable<DetalleTopico> {
    return this.api.put<DetalleTopico>(`${KAFKA}/topics/${encodeURIComponent(nombre)}/config`, {
      fijar: { 'retention.ms': String(Math.round(dias * DIA_MS)) },
    });
  }

  aumentarParticiones(nombre: string, total: number): Observable<DetalleTopico> {
    return this.api.put<DetalleTopico>(`${KAFKA}/topics/${encodeURIComponent(nombre)}/partitions`, { total });
  }

  borrarTopico(nombre: string): Observable<unknown> {
    return this.api.delete(`${KAFKA}/topics/${encodeURIComponent(nombre)}?confirmar=${encodeURIComponent(nombre)}`);
  }

  grupos(): Observable<ResumenGrupo[]> {
    return this.api.get<ResumenGrupo[]>(`${KAFKA}/consumer-groups`);
  }

  grupo(nombre: string): Observable<DetalleGrupo> {
    return this.api.get<DetalleGrupo>(`${KAFKA}/consumer-groups/${encodeURIComponent(nombre)}`);
  }

  moverOffsets(grupo: string, topico: string, hacia: 'INICIO' | 'FIN'): Observable<DetalleGrupo> {
    return this.api.post<DetalleGrupo>(`${KAFKA}/consumer-groups/${encodeURIComponent(grupo)}/offsets`, { topico, hacia });
  }

  colas(): Observable<EstadoCola[]> {
    return this.api.get<EstadoCola[]>(`${RABBIT}/queues`);
  }

  mensajes(cola: string, max = 10): Observable<MensajeEnCola[]> {
    return this.api.get<MensajeEnCola[]>(
      `${RABBIT}/queues/${encodeURIComponent(cola)}/messages`,
      new HttpParams().set('max', max),
    );
  }

  reprocesar(dlq: string): Observable<ResultadoReproceso> {
    return this.api.post<ResultadoReproceso>(`${RABBIT}/queues/${encodeURIComponent(dlq)}/reprocess`, {});
  }

  vaciar(cola: string): Observable<unknown> {
    return this.api.delete(`${RABBIT}/queues/${encodeURIComponent(cola)}/messages`);
  }
}

/** retention.ms -> "7 días", "12 h", "sin límite". */
export function retencionLegible(ms: string | null | undefined): string {
  if (ms == null) return '—';
  const n = Number(ms);
  if (n < 0) return 'sin límite';
  if (n >= DIA_MS) return `${+(n / DIA_MS).toFixed(1)} días`;
  return `${+(n / 3_600_000).toFixed(1)} h`;
}

export function mensajeMensajeria(error: unknown, accion: string): string {
  if (error instanceof HttpErrorResponse) {
    const cuerpo = error.error as { mensaje?: string; message?: string; detalles?: string[] } | null;
    const detalle = [cuerpo?.mensaje ?? cuerpo?.message, ...(cuerpo?.detalles ?? [])].filter(Boolean).join(' · ');
    if (error.status === 0) return 'No hay conexión con el servidor.';
    if (error.status === 403) return detalle || 'Solo el rol ADMIN administra la mensajería.';
    if (error.status === 503) return 'El administrador no está disponible en este momento.';
    if (error.status === 502) return detalle || 'El broker no respondió a tiempo.';
    if (detalle) return detalle;
  }
  return `No se pudo ${accion}.`;
}
