import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EnVivoService } from '../../../core/http/en-vivo.service';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';

import { descargarCsv, fechaParaArchivo } from '../../../core/util/exportar-csv';
import { CatalogoService } from '../catalogo.service';
import { Repuesto } from '../catalogo.models';
import { mensajeDeError } from '../mensaje-error';
import { RepuestoForm } from './repuesto-form';

/** Repuestos de la empresa, con su stock y su stock minimo. */
@Component({
  selector: 'app-repuestos',
  imports: [
    FormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTableModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatPaginatorModule,
    MatSlideToggleModule,
    RouterLink,
    RepuestoForm,
  ],
  templateUrl: './repuestos.html',
  styleUrl: './repuestos.scss',
})
export class Repuestos implements OnInit {
  private catalogo = inject(CatalogoService);
  private readonly enVivo = inject(EnVivoService);
  private readonly destruir = inject(DestroyRef);

  protected readonly columnas = ['sku', 'nombre', 'stock', 'minimo', 'costo', 'acciones'];

  protected readonly repuestos = signal<Repuesto[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly aviso = signal<string | null>(null);
  protected readonly total = signal(0);
  protected readonly pagina = signal(0);
  protected readonly tamano = signal(20);

  protected readonly formularioAbierto = signal(false);
  protected readonly enEdicion = signal<Repuesto | null>(null);
  protected readonly confirmando = signal<number | null>(null);

  /** Cuando esta activo se consulta el endpoint de bajo minimo, que ademas
      viene ordenado por stock ascendente: lo mas urgente arriba. */
  protected readonly soloBajoMinimo = signal(false);
  protected readonly cuantosBajoMinimo = signal(0);

  /** Busqueda y estado se aplican sobre lo cargado; "solo bajo minimo" va al servidor. */
  protected readonly texto = signal('');
  protected readonly estado = signal<'todos' | 'activos' | 'inactivos'>('todos');
  protected readonly visibles = computed(() => {
    const texto = sinTildes(this.texto());
    const estado = this.estado();
    return this.repuestos().filter((r) => {
      if (estado === 'activos' && !r.activo) return false;
      if (estado === 'inactivos' && r.activo) return false;
      return !texto || sinTildes(`${r.sku} ${r.nombre}`).includes(texto);
    });
  });

  ngOnInit(): void {
    this.cargar();
    // Refresco silencioso: el stock baja al asignar una orden y vuelve al cancelarla.
    this.enVivo.respaldo$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => this.cargar(true));
    this.enVivo.actividad$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => this.cargar(true));
  }

  protected cargar(silencioso = false): void {
    if (this.soloBajoMinimo()) {
      // cargarBajoMinimo ya deja el contador al dia; no se pide dos veces
      this.cargarBajoMinimo(silencioso);
      return;
    }
    this.contarBajoMinimo();
    if (!silencioso) this.cargando.set(true);
    if (!silencioso) this.error.set(null);
    this.catalogo.listarRepuestos(this.pagina(), this.tamano()).subscribe({
      next: (pagina) => {
        this.repuestos.set(pagina.content);
        this.total.set(pagina.totalElements);
        if (!silencioso) this.cargando.set(false);
      },
      error: (e) => {
        if (!silencioso) this.error.set(mensajeDeError(e, 'cargar los repuestos'));
        this.repuestos.set([]);
        this.total.set(0);
        if (!silencioso) this.cargando.set(false);
      },
    });
  }

  private cargarBajoMinimo(silencioso = false): void {
    if (!silencioso) this.cargando.set(true);
    if (!silencioso) this.error.set(null);
    this.catalogo.repuestosBajoMinimo().subscribe({
      next: (lista) => {
        this.repuestos.set(lista);
        this.total.set(lista.length);
        this.cuantosBajoMinimo.set(lista.length);
        if (!silencioso) this.cargando.set(false);
      },
      error: (e) => {
        if (!silencioso) this.error.set(mensajeDeError(e, 'cargar los repuestos bajo su minimo'));
        this.repuestos.set([]);
        this.total.set(0);
        if (!silencioso) this.cargando.set(false);
      },
    });
  }

  /** El aviso se muestra siempre, se este filtrando o no: es el punto de
      HU-19, que la persona se entere sin tener que ir a buscarlo. */
  private contarBajoMinimo(): void {
    this.catalogo.repuestosBajoMinimo().subscribe({
      next: (lista) => this.cuantosBajoMinimo.set(lista.length),
      error: () => this.cuantosBajoMinimo.set(0),
    });
  }

  protected alternarBajoMinimo(activo: boolean): void {
    this.soloBajoMinimo.set(activo);
    this.pagina.set(0);
    this.cargar();
  }

  protected cambiarPagina(evento: PageEvent): void {
    this.pagina.set(evento.pageIndex);
    this.tamano.set(evento.pageSize);
    this.cargar();
  }

  protected nuevo(): void {
    this.enEdicion.set(null);
    this.formularioAbierto.set(true);
    this.aviso.set(null);
  }

  protected editar(repuesto: Repuesto): void {
    this.enEdicion.set(repuesto);
    this.formularioAbierto.set(true);
    this.aviso.set(null);
  }

  protected cerrarFormulario(): void {
    this.formularioAbierto.set(false);
    this.enEdicion.set(null);
  }

  protected alGuardar(repuesto: Repuesto): void {
    this.aviso.set(`Repuesto ${repuesto.sku} guardado.`);
    this.cerrarFormulario();
    this.cargar();
  }

  protected pedirConfirmacion(repuesto: Repuesto): void {
    this.confirmando.set(repuesto.id);
  }

  protected cancelarConfirmacion(): void {
    this.confirmando.set(null);
  }

  protected desactivar(repuesto: Repuesto): void {
    this.confirmando.set(null);
    this.error.set(null);
    this.catalogo.desactivarRepuesto(repuesto.id).subscribe({
      next: () => {
        this.aviso.set(`Repuesto ${repuesto.sku} desactivado.`);
        this.cargar();
      },
      error: (e) => this.error.set(mensajeDeError(e, 'desactivar el repuesto')),
    });
  }

  protected exportar(): void {
    descargarCsv(
      `repuestos-${fechaParaArchivo()}.csv`,
      ['SKU', 'Nombre', 'Stock', 'Stock mínimo', 'Costo unitario', 'Activo', 'Bajo mínimo'],
      this.visibles().map((r) => [r.sku, r.nombre, r.stock, r.stockMinimo, r.costoUnitario, r.activo ? 'Sí' : 'No', r.bajoMinimo ? 'Sí' : 'No']),
    );
  }

  protected moneda(valor: number | null): string {
    if (valor === null || valor === undefined) {
      return '—';
    }
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      maximumFractionDigits: 0,
    }).format(valor);
  }
}

function sinTildes(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
