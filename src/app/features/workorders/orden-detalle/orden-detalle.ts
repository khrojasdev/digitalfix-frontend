import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AsyncPipe, DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, filter, map, of } from 'rxjs';

import { AuthContextService } from '../../../core/auth/auth-context.service';
import { CatalogoService } from '../../catalog/catalogo.service';
import { AsignarTecnicoDialog, DatosAsignacion } from '../asignar-tecnico.dialog';
import { CambioConfirmado, CambioEstadoDialog, DatosCambioEstado } from '../cambio-estado.dialog';
import {
  CambioDeEstado,
  EstadoOrden,
  NOMBRE_ESTADO,
  Orden,
  OrdenesService,
  TRANSICIONES,
  admiteAsignacion,
  admiteLiberacion,
  clientePuedeCancelar,
  esConflictoDeVersion,
  esReasignacion,
  mensajeOrdenes,
  pasoDelTecnico,
  tecnicoPuedeCancelar,
} from '../ordenes.service';
import { DatosLiberacion, LiberarOrdenDialog } from '../liberar-orden.dialog';
import { EnVivoService } from '../../../core/http/en-vivo.service';

/**
 * Detalle de una orden: sus datos, las acciones que el rol permite y el
 * historial completo (quien hizo cada paso, cuando y con que comentario).
 * El backend decide quien la puede ver: el cliente las suyas, el tecnico las
 * asignadas y el resto de los roles las de su empresa.
 */
@Component({
  selector: 'app-orden-detalle',
  standalone: true,
  imports: [AsyncPipe, DatePipe, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule, RouterLink],
  templateUrl: './orden-detalle.html',
  styleUrl: './orden-detalle.scss',
})
export class OrdenDetalle implements OnInit {
  private readonly ruta = inject(ActivatedRoute);
  private readonly service = inject(OrdenesService);
  private readonly catalogo = inject(CatalogoService);
  private readonly dialogo = inject(MatDialog);
  private readonly aviso = inject(MatSnackBar);
  private readonly authContext = inject(AuthContextService);

  protected readonly nombreEstado: Record<string, string | undefined> = NOMBRE_ESTADO;
  protected readonly gestiona$ = this.authContext.tieneAlguno$(['ADMIN', 'SUPERVISOR']);
  protected readonly esTecnico$ = this.authContext.tieneAlguno$(['TECNICO']);
  protected readonly veAuditoria$ = this.authContext.tieneAlguno$(['ADMIN', 'AUDITOR']);
  // Las acciones de gestion y de tecnico van antes en la plantilla: si alguien
  // tiene ademas CLIENTE, ve esas.
  protected readonly esCliente$ = this.authContext.tieneAlguno$(['CLIENTE']);
  protected readonly esReasignacion = esReasignacion;
  protected readonly clientePuedeCancelar = clientePuedeCancelar;
  private readonly enVivo = inject(EnVivoService);
  private readonly destruir = inject(DestroyRef);

  protected readonly id = signal<number>(0);
  protected readonly cargando = signal(false);
  protected readonly trabajando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly orden = signal<Orden | null>(null);
  protected readonly historial = signal<CambioDeEstado[]>([]);
  protected readonly nombreServicio = signal<string | null>(null);

  protected readonly transiciones = computed<EstadoOrden[]>(() => {
    const o = this.orden();
    return o ? TRANSICIONES[o.estado] ?? [] : [];
  });
  protected readonly puedeAsignar = computed(() => {
    const o = this.orden();
    return !!o && admiteAsignacion(o.estado);
  });
  protected readonly puedeLiberar = computed(() => {
    const o = this.orden();
    return !!o && admiteLiberacion(o.estado);
  });
  protected readonly puedeCancelarPorEmergencia = computed(() => {
    const o = this.orden();
    return !!o && tecnicoPuedeCancelar(o.estado);
  });
  protected readonly pasoTecnico = computed(() => {
    const o = this.orden();
    return o ? pasoDelTecnico(o.estado) : null;
  });
  /** El historial del mas reciente al mas antiguo. */
  protected readonly pasos = computed(() => [...this.historial()].reverse());

  ngOnInit(): void {
    this.id.set(Number(this.ruta.snapshot.paramMap.get('id')));
    this.cargar();
    // Si alguien mas la cambia mientras esta abierta, se recarga sola.
    this.enVivo.actividad$
      .pipe(
        filter((e) => e.ordenId === this.id()),
        takeUntilDestroyed(this.destruir),
      )
      .subscribe(() => {
        if (!this.trabajando()) this.cargar(true);
      });
    // Sin canal en vivo (API Gateway no deja pasar SSE), se recarga sola cada
    // pocos segundos para no depender del boton Actualizar.
    this.enVivo.respaldo$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => {
      if (!this.trabajando()) this.cargar(true);
    });
  }

  protected cargar(silencioso = false): void {
    if (!Number.isInteger(this.id()) || this.id() <= 0) {
      if (!silencioso) this.error.set('El número de orden no es válido.');
      return;
    }
    if (!silencioso) this.cargando.set(true);
    if (!silencioso) this.error.set(null);
    this.service.detalle(this.id()).subscribe({
      next: (detalle) => {
        this.orden.set(detalle.orden);
        this.historial.set(detalle.historial ?? []);
        if (!silencioso) this.cargando.set(false);
        this.buscarServicio(detalle.orden.servicioId);
      },
      error: (e: unknown) => {
        if (!silencioso) this.error.set(mensajeOrdenes(e, 'cargar la orden'));
        if (!silencioso) this.cargando.set(false);
      },
    });
  }

  private buscarServicio(servicioId: number): void {
    this.catalogo
      .obtenerServicio(servicioId)
      .pipe(catchError(() => of(null)))
      .subscribe((s) => this.nombreServicio.set(s ? `${s.codigo} · ${s.nombre}` : `Servicio #${servicioId}`));
  }

  protected cambiarA(destino: EstadoOrden, accion?: string): void {
    const o = this.orden();
    if (!o) return;
    const ref = this.dialogo.open<CambioEstadoDialog, DatosCambioEstado, CambioConfirmado>(CambioEstadoDialog, {
      data: { ordenId: o.id, destino, accion },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((confirmado) => {
      if (!confirmado) return;
      this.trabajando.set(true);
      this.service.cambiarEstado(o.id, destino, confirmado.comentario, o.version).subscribe({
        next: () => {
          this.trabajando.set(false);
          this.aviso.open(`Orden #${o.id}: ${NOMBRE_ESTADO[destino]}.`, 'Cerrar', { duration: 4000 });
          this.cargar();
        },
        error: (e: unknown) => {
          this.trabajando.set(false);
          this.aviso.open(mensajeOrdenes(e, 'cambiar el estado'), 'Cerrar', { duration: 5000 });
          if (esConflictoDeVersion(e)) this.cargar();
        },
      });
    });
  }

  /** El cliente cancela su orden (solo antes de que el tecnico salga a terreno). */
  protected cancelarComoCliente(): void {
    const o = this.orden();
    if (!o) return;
    const ref = this.dialogo.open<CambioEstadoDialog, DatosCambioEstado, CambioConfirmado>(CambioEstadoDialog, {
      data: {
        ordenId: o.id,
        destino: 'CANCELADA',
        accion: 'Cancelar mi orden',
        ayuda: 'Si quieres, cuéntanos por qué. Si ya se le había reservado material, vuelve al stock.',
      },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((confirmado) => {
      if (confirmado) this.cambiarEstadoDirecto('CANCELADA', confirmado.comentario);
    });
  }

  /**
   * Emergencia en terreno: el tecnico a cargo cancela la orden con motivo
   * obligatorio. Si el trabajo se puede hacer pero no por el, lo correcto es
   * liberarla con "No puedo seguir".
   */
  protected cancelarPorEmergencia(): void {
    const o = this.orden();
    if (!o) return;
    const ref = this.dialogo.open<CambioEstadoDialog, DatosCambioEstado, CambioConfirmado>(CambioEstadoDialog, {
      data: {
        ordenId: o.id,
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
      if (confirmado) this.cambiarEstadoDirecto('CANCELADA', confirmado.comentario);
    });
  }

  private cambiarEstadoDirecto(destino: EstadoOrden, comentario: string | null): void {
    const o = this.orden();
    if (!o) return;
    this.trabajando.set(true);
    this.service.cambiarEstado(o.id, destino, comentario, o.version).subscribe({
      next: () => {
        this.trabajando.set(false);
        this.aviso.open(`Orden #${o.id}: ${NOMBRE_ESTADO[destino]}.`, 'Cerrar', { duration: 4000 });
        this.cargar();
      },
      error: (e: unknown) => {
        this.trabajando.set(false);
        this.aviso.open(mensajeOrdenes(e, 'cancelar la orden'), 'Cerrar', { duration: 6000 });
        this.cargar();
      },
    });
  }

  /** El tecnico (o el supervisor por el) libera la orden con un motivo. */
  protected liberar(porGestion: boolean): void {
    const o = this.orden();
    if (!o) return;
    const ref = this.dialogo.open<LiberarOrdenDialog, DatosLiberacion, Orden>(LiberarOrdenDialog, {
      data: { orden: o, porGestion },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((liberada) => {
      if (!liberada) return;
      this.aviso.open(`Orden #${o.id} liberada: queda por reasignar.`, 'Cerrar', { duration: 5000 });
      this.cargar();
    });
  }

  protected asignar(): void {
    const o = this.orden();
    if (!o) return;
    const ref = this.dialogo.open<AsignarTecnicoDialog, DatosAsignacion>(AsignarTecnicoDialog, {
      data: { orden: o, servicio: this.nombreServicio() ?? `Servicio #${o.servicioId}` },
      autoFocus: 'first-tabbable',
    });
    ref.afterClosed().subscribe((actualizada: Orden | undefined) => {
      if (actualizada) this.cargar();
    });
  }
}
