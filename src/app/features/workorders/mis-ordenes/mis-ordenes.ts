import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { EnVivoService } from '../../../core/http/en-vivo.service';
import { CatalogoService } from '../../catalog/catalogo.service';
import { Servicio } from '../../catalog/catalogo.models';
import {
  EstadoOrden,
  NOMBRE_ESTADO,
  Orden,
  OrdenesService,
  admiteLiberacion,
  esConflictoDeVersion,
  mensajeOrdenes,
  pasoDelTecnico,
  tecnicoPuedeCancelar,
} from '../ordenes.service';
import { DatosLiberacion, LiberarOrdenDialog } from '../liberar-orden.dialog';
import { Tecnico } from '../tecnicos/tecnicos.service';
import { CambioConfirmado, CambioEstadoDialog, DatosCambioEstado } from '../cambio-estado.dialog';

type Vista = 'pendientes' | 'todas';

/**
 * Pantalla del TECNICO: las ordenes que tiene asignadas y un boton por orden
 * con el siguiente paso en terreno (salir, iniciar, cerrar). Cada paso pasa
 * por las mismas reglas del backend y queda en auditoria con su cuenta.
 */
@Component({
  selector: 'app-mis-ordenes',
  standalone: true,
  imports: [DatePipe, MatButtonModule, MatButtonToggleModule, MatIconModule, MatProgressBarModule, RouterLink],
  templateUrl: './mis-ordenes.html',
  styleUrl: './mis-ordenes.scss',
})
export class MisOrdenes implements OnInit {
  private readonly service = inject(OrdenesService);
  private readonly catalogo = inject(CatalogoService);
  private readonly aviso = inject(MatSnackBar);
  private readonly dialogo = inject(MatDialog);
  private readonly enVivo = inject(EnVivoService);
  private readonly destruir = inject(DestroyRef);

  protected readonly nombreEstado: Record<string, string | undefined> = NOMBRE_ESTADO;
  protected readonly pasoDelTecnico = pasoDelTecnico;
  protected readonly admiteLiberacion = admiteLiberacion;
  protected readonly tecnicoPuedeCancelar = tecnicoPuedeCancelar;

  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly tecnico = signal<Tecnico | null>(null);
  protected readonly ordenes = signal<Orden[]>([]);
  protected readonly servicios = signal<Map<number, Servicio>>(new Map());
  protected readonly cambiando = signal<number | null>(null);
  protected readonly vista = signal<Vista>('pendientes');

  protected readonly pendientes = computed(() => this.ordenes().filter((o) => pasoDelTecnico(o.estado) !== null));
  protected readonly enTerreno = computed(
    () => this.ordenes().filter((o) => o.estado === 'EN_DESPLAZAMIENTO' || o.estado === 'EN_EJECUCION').length,
  );
  protected readonly cerradas = computed(() => this.ordenes().filter((o) => o.estado === 'CERRADA').length);
  protected readonly visibles = computed(() => (this.vista() === 'pendientes' ? this.pendientes() : this.ordenes()));

  ngOnInit(): void {
    this.cargar();
    // El supervisor puede reasignarle o quitarle una orden mientras esta en
    // terreno: la lista se refresca sola, sin apretar Actualizar.
    this.enVivo.respaldo$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => {
      if (this.cambiando() === null) this.cargar(true);
    });
    this.enVivo.actividad$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => {
      if (this.cambiando() === null) this.cargar(true);
    });
  }

  protected cargar(silencioso = false): void {
    if (!silencioso) this.cargando.set(true);
    if (!silencioso) this.error.set(null);
    this.service.misOrdenes().subscribe({
      next: (datos) => {
        this.tecnico.set(datos?.tecnico ?? null);
        this.ordenes.set(datos?.ordenes ?? []);
        if (!silencioso) this.cargando.set(false);
      },
      error: (e: unknown) => {
        if (!silencioso) this.error.set(mensajeOrdenes(e, 'cargar tus órdenes'));
        if (!silencioso) this.cargando.set(false);
      },
    });
    // Los nombres de los servicios son un extra: si el catalogo falla, se
    // muestra el numero del servicio y la pantalla sigue funcionando.
    this.catalogo
      .listarServicios(0, 100, false)
      .pipe(map((pagina) => new Map((pagina?.content ?? []).map((s) => [s.id, s]))))
      .subscribe({ next: (mapa) => this.servicios.set(mapa), error: () => undefined });
  }

  protected nombreServicio(id: number): string {
    return this.servicios().get(id)?.nombre ?? `Servicio #${id}`;
  }

  /** Pide un comentario opcional (que hizo, que falta) y avanza la orden. */
  protected pedirComentario(orden: Orden): void {
    const paso = pasoDelTecnico(orden.estado);
    if (!paso) return;
    const ref = this.dialogo.open<CambioEstadoDialog, DatosCambioEstado, CambioConfirmado>(CambioEstadoDialog, {
      data: { ordenId: orden.id, destino: paso.destino, accion: paso.accion },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((confirmado) => {
      if (confirmado) this.avanzar(orden, confirmado.comentario);
    });
  }

  protected avanzar(orden: Orden, comentario?: string | null): void {
    const paso = pasoDelTecnico(orden.estado);
    if (!paso) return;
    this.cambiando.set(orden.id);
    this.service.cambiarEstado(orden.id, paso.destino, comentario, orden.version).subscribe({
      next: (actualizada) => {
        this.ordenes.update((lista) => lista.map((o) => (o.id === actualizada.id ? actualizada : o)));
        this.cambiando.set(null);
        this.aviso.open(`Orden #${orden.id}: ${NOMBRE_ESTADO[paso.destino as EstadoOrden]}.`, 'Cerrar', { duration: 4000 });
      },
      error: (e: unknown) => {
        this.cambiando.set(null);
        this.aviso.open(mensajeOrdenes(e, 'actualizar la orden'), 'Cerrar', { duration: 5000 });
        // La reasignaron o la cambio el supervisor: se recarga para ver como quedo.
        if (esConflictoDeVersion(e) || (e as { status?: number })?.status === 403) this.cargar();
      },
    });
  }

  /**
   * Emergencia en terreno: el trabajo ya no se puede hacer y la orden se
   * cancela con motivo obligatorio. Si el trabajo si se puede hacer pero no
   * por el, lo correcto es liberarla (boton "No puedo seguir").
   */
  protected cancelarPorEmergencia(orden: Orden): void {
    const ref = this.dialogo.open<CambioEstadoDialog, DatosCambioEstado, CambioConfirmado>(CambioEstadoDialog, {
      data: {
        ordenId: orden.id,
        destino: 'CANCELADA',
        accion: 'Cancelar la orden',
        ayuda:
          'Úsalo solo si el trabajo ya no se puede hacer. El cliente y el supervisor reciben el aviso, ' +
          'el motivo queda en la auditoría y los repuestos reservados vuelven al stock.',
        motivoObligatorio: true,
      },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((confirmado) => {
      if (confirmado) this.cancelar(orden, confirmado.comentario);
    });
  }

  private cancelar(orden: Orden, motivo: string | null): void {
    this.cambiando.set(orden.id);
    this.service.cambiarEstado(orden.id, 'CANCELADA', motivo, orden.version).subscribe({
      next: (actualizada) => {
        this.ordenes.update((lista) => lista.map((o) => (o.id === actualizada.id ? actualizada : o)));
        this.cambiando.set(null);
        this.aviso.open(`Orden #${orden.id} cancelada. El supervisor ya fue avisado.`, 'Cerrar', { duration: 5000 });
      },
      error: (e: unknown) => {
        this.cambiando.set(null);
        this.aviso.open(mensajeOrdenes(e, 'cancelar la orden'), 'Cerrar', { duration: 5000 });
        if (esConflictoDeVersion(e) || (e as { status?: number })?.status === 403) this.cargar();
      },
    });
  }

  /** No puede seguir: la libera con un motivo y sale de su lista. */
  protected liberar(orden: Orden): void {
    const ref = this.dialogo.open<LiberarOrdenDialog, DatosLiberacion, Orden>(LiberarOrdenDialog, {
      data: { orden },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((liberada) => {
      if (!liberada) return;
      this.ordenes.update((lista) => lista.filter((o) => o.id !== liberada.id));
      this.aviso.open(`Orden #${liberada.id} liberada. El supervisor ya fue avisado.`, 'Cerrar', { duration: 5000 });
    });
  }
}
