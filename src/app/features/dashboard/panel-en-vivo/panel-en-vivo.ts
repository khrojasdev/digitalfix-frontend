import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';

import { AlertaSla, EnVivoService, MS_RESPALDO } from '../../../core/http/en-vivo.service';
import { PanelEnVivo, ReportesService } from '../../reports/reportes.service';
import { NOMBRE_ESTADO } from '../../workorders/ordenes.service';

interface ItemFeed {
  ordenId: number;
  texto: string;
  estado: string;
  en: string;
}

const ETIQUETA_ULTIMA_HORA: Array<{ clave: string; nombre: string; icono: string }> = [
  { clave: 'creadas', nombre: 'Creadas', icono: 'add_task' },
  { clave: 'asignadas', nombre: 'Asignadas', icono: 'engineering' },
  { clave: 'reasignadas', nombre: 'Reasignadas', icono: 'swap_horiz' },
  { clave: 'liberadas', nombre: 'Liberadas', icono: 'assignment_return' },
  { clave: 'cerradas', nombre: 'Cerradas', icono: 'task_alt' },
  { clave: 'canceladas', nombre: 'Canceladas', icono: 'cancel' },
];

/**
 * Panel en tiempo real del supervisor.
 *
 * La foto inicial viene de report (GET /api/reports/en-vivo). Despues, cada
 * evento que llega por el canal en vivo (Kafka -> BFF -> SSE) se agrega al
 * feed al instante y la foto se vuelve a pedir, agrupando los eventos que
 * llegan seguidos. Las alertas de SLA se aplican en cuanto llegan.
 */
@Component({
  selector: 'app-panel-en-vivo',
  standalone: true,
  imports: [DatePipe, MatButtonModule, MatIconModule, MatTooltipModule, RouterLink],
  templateUrl: './panel-en-vivo.html',
  styleUrl: './panel-en-vivo.scss',
})
export class PanelEnVivoComponent implements OnInit {
  private readonly reportes = inject(ReportesService);
  protected readonly enVivo = inject(EnVivoService);
  private readonly destruir = inject(DestroyRef);
  private readonly refrescar$ = new Subject<void>();

  protected readonly nombreEstado: Record<string, string | undefined> = NOMBRE_ESTADO;
  protected readonly etiquetas = ETIQUETA_ULTIMA_HORA;

  protected readonly foto = signal<PanelEnVivo | null>(null);
  protected readonly sinReport = signal(false);
  protected readonly alertas = signal<Map<string, AlertaSla>>(new Map());
  protected readonly feed = signal<ItemFeed[]>([]);

  protected readonly listaAlertas = computed(() =>
    [...this.alertas().values()].sort(
      (a, b) => (a.severidad === b.severidad ? 0 : a.severidad === 'ALTA' ? -1 : 1) || a.detectadaEn.localeCompare(b.detectadaEn),
    ),
  );
  protected readonly abiertas = computed(() =>
    Object.entries(this.foto()?.abiertasPorEstado ?? {}).map(([estado, n]) => ({ estado, n })),
  );
  protected readonly grafico = computed(() => {
    const puntos = this.foto()?.eventosPorMinuto ?? [];
    const max = Math.max(1, ...puntos.map((p) => p.eventos));
    return puntos.map((p) => ({ ...p, alto: Math.round((p.eventos / max) * 100) }));
  });

  protected readonly textoConexion = computed(() => {
    switch (this.enVivo.estado()) {
      case 'conectado':
        return 'En vivo';
      case 'conectando':
        return 'Conectando…';
      case 'sin-acceso':
        return 'Sin acceso al canal en vivo';
      default:
        // Sin canal, el panel se refresca solo cada pocos segundos: se avisa
        // eso, que es lo que esta pasando, y no "Reconectando".
        return `Actualizando cada ${MS_RESPALDO / 1000} s`;
    }
  });

  ngOnInit(): void {
    this.cargar();
    this.refrescar$.pipe(debounceTime(1500), takeUntilDestroyed(this.destruir)).subscribe(() => this.cargar());

    this.enVivo.actividad$.pipe(takeUntilDestroyed(this.destruir)).subscribe((e) => {
      this.feed.update((lista) =>
        [{ ordenId: e.ordenId, texto: describir(e), estado: e.estadoNuevo, en: e.ocurridoEn }, ...lista].slice(0, 20),
      );
      this.refrescar$.next();
    });

    // Sin canal en vivo (API Gateway no deja pasar SSE), el panel se refresca
    // solo cada pocos segundos: las cifras y las alertas las arma report, que
    // sigue leyendo Kafka igual.
    this.enVivo.respaldo$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => this.cargar());

    this.enVivo.alertas$.pipe(takeUntilDestroyed(this.destruir)).subscribe((a) => {
      this.alertas.update((mapa) => {
        const nuevo = new Map(mapa);
        const clave = `${a.ordenId}:${a.tipo}`;
        if (a.activa) nuevo.set(clave, a);
        else nuevo.delete(clave);
        return nuevo;
      });
    });
  }

  protected cargar(): void {
    this.reportes.enVivo().subscribe({
      next: (foto) => {
        this.sinReport.set(false);
        this.foto.set(foto);
        this.alertas.set(new Map((foto.alertasActivas ?? []).map((a) => [`${a.ordenId}:${a.tipo}`, a])));
        if (this.feed().length === 0) {
          this.feed.set(
            (foto.ultimosEventos ?? []).map((e) => ({
              ordenId: e.ordenId,
              texto: describir(e),
              estado: e.estadoNuevo,
              en: e.ocurridoEn,
            })),
          );
        }
      },
      error: () => this.sinReport.set(true),
    });
  }

  protected valor(clave: string): number {
    return this.foto()?.ultimaHora?.[clave] ?? 0;
  }
}

/** Una linea legible para el feed. */
export function describir(e: {
  ordenId: number;
  estadoAnterior: string | null;
  estadoNuevo: string;
  tecnicoNombre?: string | null;
  autorNombre?: string | null;
  nota?: string | null;
}): string {
  const orden = `#${e.ordenId}`;
  const tecnico = e.tecnicoNombre ?? 'el técnico';
  switch (e.estadoNuevo) {
    case 'CREADA':
      return `Nueva orden ${orden}`;
    case 'ASIGNADA':
      return e.estadoAnterior && e.estadoAnterior !== 'CREADA'
        ? `${orden} reasignada a ${tecnico}`
        : `${orden} asignada a ${tecnico}`;
    case 'EN_DESPLAZAMIENTO':
      return `${tecnico} va en camino a ${orden}`;
    case 'EN_EJECUCION':
      return `${tecnico} comenzó ${orden}`;
    case 'POR_REASIGNAR':
      return `${tecnico} liberó ${orden}${e.nota ? `: ${e.nota}` : ''}`;
    case 'CERRADA':
      return `${orden} cerrada`;
    case 'CANCELADA':
      return `${orden} cancelada${e.autorNombre ? ` por ${e.autorNombre}` : ''}`;
    default:
      return `${orden}: ${e.estadoNuevo}`;
  }
}
