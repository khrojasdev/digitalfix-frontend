import { Injectable, inject } from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ApiService } from '../../core/http/api.service';
import type { AlertaSla } from '../../core/http/en-vivo.service';

export interface Indicadores {
  ordenesTotales: number;
  tiempoMedioResolucionMinutos: number | null;
  conteoPorEstado: Record<string, number>;
}

export interface ServicioRanking {
  servicioId: number;
  cantidadSolicitudes: number;
}

/** Ordenes creadas en una hora del dia (0 a 23) dentro del periodo. */
export interface OrdenesPorHora {
  hora: number;
  cantidad: number;
}

/** Periodos que acepta ms-digitalfix-report. */
export type Periodo = '24h' | '7d' | '30d';

export const PERIODOS: Array<{ codigo: Periodo; nombre: string }> = [
  { codigo: '24h', nombre: 'Últimas 24 horas' },
  { codigo: '7d', nombre: 'Últimos 7 días' },
  { codigo: '30d', nombre: 'Últimos 30 días' },
];

/** GET /api/reports/en-vivo: foto del panel en tiempo real (armada con Kafka). */
export interface PanelEnVivo {
  empresaId: number;
  generadoEn: string;
  ventanaMinutos: number;
  abiertasPorEstado: Record<string, number>;
  ultimaHora: Record<string, number>;
  eventosPorMinuto: Array<{ minuto: string; eventos: number }>;
  minutosMedioHastaAsignar: number | null;
  porReasignar: Array<{ ordenId: number; liberadaPor: string | null; motivo: string | null; minutosEsperando: number }>;
  alertasActivas: AlertaSla[];
  ultimosEventos: Array<{
    ordenId: number;
    estadoAnterior: string | null;
    estadoNuevo: string;
    reasignacion: boolean;
    tecnicoNombre: string | null;
    autorNombre: string | null;
    nota: string | null;
    ocurridoEn: string;
  }>;
}

/**
 * Entrada del frontend a los reportes, a traves del BFF (/api/reports).
 */
@Injectable({ providedIn: 'root' })
export class ReportesService {
  private api = inject(ApiService);

  indicadores(periodo: Periodo = '24h'): Observable<Indicadores> {
    const params = new HttpParams().set('periodo', periodo);
    return this.api.get<Indicadores>('api/reports/indicators', params);
  }

  topServicios(periodo: Periodo = '24h'): Observable<ServicioRanking[]> {
    const params = new HttpParams().set('periodo', periodo);
    return this.api.get<ServicioRanking[]>('api/reports/top-services', params);
  }

  /** Panel en tiempo real: lo que paso en la ultima hora y las alertas de SLA activas. */
  enVivo(): Observable<PanelEnVivo> {
    return this.api.get<PanelEnVivo>('api/reports/en-vivo');
  }

  /** KPI del caso "ordenes por hora": las 24 horas del dia con su cantidad. */
  ordenesPorHora(periodo: Periodo = '24h'): Observable<OrdenesPorHora[]> {
    const params = new HttpParams().set('periodo', periodo);
    return this.api.get<OrdenesPorHora[]>('api/reports/orders-by-hour', params);
  }
}

/** 187.4 minutos -> "3 h 7 min". */
export function formatoDuracion(minutos: number | null | undefined): string {
  if (minutos === null || minutos === undefined || Number.isNaN(minutos)) return '—';
  const total = Math.round(minutos);
  if (total < 60) return `${total} min`;
  const horas = Math.floor(total / 60);
  const resto = total % 60;
  if (horas < 24) return resto ? `${horas} h ${resto} min` : `${horas} h`;
  const dias = Math.floor(horas / 24);
  const horasResto = horas % 24;
  return horasResto ? `${dias} d ${horasResto} h` : `${dias} d`;
}
