import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MsalService } from '@azure/msal-angular';
import { EMPTY, Observable, filter, interval, map, share } from 'rxjs';

import { environment } from '../../../environments/environment';
import { scopesDeAcceso } from '../auth/msal.config';

/** Un hecho de una orden, tal como llega del topico digitalfix.ordenes.actividad. */
export interface ActividadEnVivo {
  ordenId: number;
  empresaId?: number;
  tipo?: string;
  estadoAnterior: string | null;
  estadoNuevo: string;
  tecnicoNombre?: string | null;
  autorNombre?: string | null;
  nota?: string | null;
  ocurridoEn: string;
}

/** Alerta de SLA del topico digitalfix.sla.alertas (la produce report). */
export interface AlertaSla {
  tipo: 'SIN_ASIGNAR' | 'SIN_TECNICO' | 'DESPLAZAMIENTO_EXCEDIDO' | 'EJECUCION_EXCEDIDA' | string;
  severidad: 'MEDIA' | 'ALTA' | string;
  activa: boolean;
  ordenId: number;
  empresaId: number;
  estado: string;
  minutosEnEstado: number;
  limiteMinutos: number;
  tecnicoNombre: string | null;
  mensaje: string;
  detectadaEn: string;
}

export type EstadoConexion = 'desconectado' | 'conectando' | 'conectado' | 'reconectando' | 'sin-acceso';

interface EventoSse {
  evento: string;
  datos: unknown;
}

/** Cada cuanto se refrescan las pantallas cuando no hay canal en vivo. */
export const MS_RESPALDO = 3000;

/**
 * Canal en vivo del BFF (GET /api/stream/panel, Server-Sent Events).
 *
 * Se abre con fetch y no con EventSource porque EventSource no deja mandar la
 * cabecera Authorization: con fetch el token va igual que en cualquier otra
 * llamada y nunca en la URL.
 *
 * Hay una sola conexion para toda la aplicacion: se abre cuando la primera
 * pantalla se suscribe y se cierra cuando se va la ultima. Si se corta, se
 * reintenta con espera creciente (2, 4, 8... hasta 30 s).
 */
@Injectable({ providedIn: 'root' })
export class EnVivoService {
  private readonly msal = inject(MsalService);
  private readonly enNavegador = isPlatformBrowser(inject(PLATFORM_ID));

  /** Para mostrar "en vivo", "reconectando"... en pantalla. */
  readonly estado = signal<EstadoConexion>('desconectado');

  private readonly eventos$: Observable<EventoSse> = new Observable<EventoSse>((suscriptor) => {
    const control = new AbortController();
    let intentos = 0;
    let espera: ReturnType<typeof setTimeout> | undefined;

    const conectar = async (): Promise<void> => {
      this.estado.set(intentos === 0 ? 'conectando' : 'reconectando');
      try {
        const respuesta = await fetch(`${environment.apiUrl}/api/stream/panel`, {
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${await this.token()}` },
          signal: control.signal,
        });
        if (respuesta.status === 403) {
          // El rol no tiene panel en vivo: no tiene sentido insistir.
          this.estado.set('sin-acceso');
          return;
        }
        if (!respuesta.ok || !respuesta.body) {
          throw new Error(`HTTP ${respuesta.status}`);
        }
        intentos = 0;
        this.estado.set('conectado');
        await this.leer(respuesta.body, (e) => suscriptor.next(e));
        throw new Error('El servidor cerro el canal');
      } catch {
        if (control.signal.aborted) return;
        intentos++;
        this.estado.set('reconectando');
        const segundos = Math.min(30, 2 ** Math.min(intentos, 5));
        espera = setTimeout(() => void conectar(), segundos * 1000);
      }
    };

    void conectar();
    return () => {
      control.abort();
      if (espera) clearTimeout(espera);
      this.estado.set('desconectado');
    };
  }).pipe(share());

  /** Cambios de las ordenes de la empresa (un CLIENTE solo recibe los de las suyas). */
  readonly actividad$: Observable<ActividadEnVivo> = this.de<ActividadEnVivo>('actividad');

  /** Alertas de SLA: ordenes atrasadas o sin tecnico (ADMIN y SUPERVISOR). */
  readonly alertas$: Observable<AlertaSla> = this.de<AlertaSla>('alerta');

  /**
   * Respaldo para cuando el canal en vivo no esta disponible: emite cada pocos
   * segundos mientras no haya conexion, para que las pantallas se refresquen
   * solas igual. Hace falta cuando la aplicacion se publica detras de un API
   * Gateway HTTP, que almacena la respuesta antes de mandarla y corta las
   * conexiones largas, asi que los eventos nunca llegan. Mientras el canal
   * esta conectado no emite nada: manda el evento, que es inmediato.
   */
  readonly respaldo$: Observable<number> = this.enNavegador
    ? interval(MS_RESPALDO).pipe(filter(() => this.estado() !== 'conectado' && this.estado() !== 'sin-acceso'))
    : EMPTY;

  private de<T>(tipo: string): Observable<T> {
    if (!this.enNavegador) return EMPTY;
    return this.eventos$.pipe(
      filter((e) => e.evento === tipo),
      map((e) => e.datos as T),
    );
  }

  private async token(): Promise<string> {
    const instancia = this.msal.instance;
    const cuenta = instancia.getActiveAccount() ?? instancia.getAllAccounts()[0];
    const resultado = await instancia.acquireTokenSilent({ scopes: scopesDeAcceso, account: cuenta });
    return resultado.accessToken;
  }

  /** Lee el cuerpo y entrega cada evento SSE completo (bloques separados por una linea en blanco). */
  private async leer(cuerpo: ReadableStream<Uint8Array>, entregar: (e: EventoSse) => void): Promise<void> {
    const lector = cuerpo.getReader();
    const decodificador = new TextDecoder();
    let pendiente = '';
    for (;;) {
      const { value, done } = await lector.read();
      if (done) return;
      pendiente += decodificador.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let corte = pendiente.indexOf('\n\n');
      while (corte >= 0) {
        const evento = interpretarBloqueSse(pendiente.slice(0, corte));
        pendiente = pendiente.slice(corte + 2);
        if (evento) entregar(evento);
        corte = pendiente.indexOf('\n\n');
      }
    }
  }
}

/** Un bloque SSE ("event: x" + "data: {...}") a evento; null si es un latido o no trae datos. */
export function interpretarBloqueSse(bloque: string): EventoSse | null {
  let evento = 'message';
  const datos: string[] = [];
  for (const linea of bloque.split('\n')) {
    if (linea.startsWith(':')) continue; // comentario (latido)
    const separador = linea.indexOf(':');
    const campo = separador < 0 ? linea : linea.slice(0, separador);
    const valor = separador < 0 ? '' : linea.slice(separador + 1).replace(/^ /, '');
    if (campo === 'event') evento = valor;
    if (campo === 'data') datos.push(valor);
  }
  if (datos.length === 0) return null;
  try {
    return { evento, datos: JSON.parse(datos.join('\n')) };
  } catch {
    return null;
  }
}
