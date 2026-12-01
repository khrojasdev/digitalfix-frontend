import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EnVivoService } from '../../core/http/en-vivo.service';
import { DecimalPipe, SlicePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Observable, catchError, forkJoin, of } from 'rxjs';

import { ConfirmarDialog, DatosConfirmar } from './confirmar.dialog';
import {
  Cluster,
  DetalleGrupo,
  DetalleTopico,
  EstadoCola,
  MensajeEnCola,
  MensajeriaService,
  ResumenGrupo,
  ResumenTopico,
  mensajeMensajeria,
  retencionLegible,
} from './mensajeria.service';

/**
 * Administracion de la mensajeria (solo ADMIN).
 *
 * Kafka: brokers, topicos (particiones, replicas, ISR, offsets y
 * configuracion), crear, cambiar retencion, aumentar particiones y borrar;
 * consumer groups con su lag y la opcion de reprocesar o saltar lo pendiente.
 *
 * RabbitMQ: colas del sistema con su DLQ, ver los mensajes muertos,
 * devolverlos a su cola o vaciar la DLQ.
 */
@Component({
  selector: 'app-mensajeria',
  standalone: true,
  imports: [
    DecimalPipe,
    SlicePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTableModule,
    MatTabsModule,
    MatTooltipModule,
  ],
  templateUrl: './mensajeria.html',
  styleUrl: './mensajeria.scss',
})
export class Mensajeria implements OnInit {
  private readonly service = inject(MensajeriaService);
  private readonly enVivo = inject(EnVivoService);
  private readonly destruir = inject(DestroyRef);
  private readonly dialogo = inject(MatDialog);
  private readonly aviso = inject(MatSnackBar);

  protected readonly retencionLegible = retencionLegible;
  protected readonly cargando = signal(false);
  protected readonly trabajando = signal(false);
  protected readonly errorKafka = signal<string | null>(null);
  protected readonly errorRabbit = signal<string | null>(null);

  protected readonly cluster = signal<Cluster | null>(null);
  protected readonly topicos = signal<ResumenTopico[]>([]);
  protected readonly topico = signal<DetalleTopico | null>(null);
  protected readonly grupos = signal<ResumenGrupo[]>([]);
  protected readonly grupo = signal<DetalleGrupo | null>(null);
  protected readonly colas = signal<EstadoCola[]>([]);
  protected readonly muertos = signal<{ cola: string; mensajes: MensajeEnCola[] } | null>(null);

  protected readonly columnasTopicos = ['nombre', 'particiones', 'replicas', 'mensajes', 'estado'];
  protected readonly columnasParticiones = ['numero', 'lider', 'replicas', 'isr', 'offsets', 'mensajes'];
  protected readonly columnasOffsets = ['topico', 'particion', 'confirmado', 'fin', 'lag', 'consumidor'];
  protected readonly columnasColas = ['nombre', 'servicio', 'mensajes', 'consumidores', 'muertos', 'acciones'];

  protected readonly retencion = computed(
    () => this.topico()?.configuraciones.find((c) => c.nombre === 'retention.ms')?.valor ?? null,
  );
  protected readonly politica = computed(
    () => this.topico()?.configuraciones.find((c) => c.nombre === 'cleanup.policy')?.valor ?? null,
  );
  protected readonly minIsr = computed(
    () => this.topico()?.configuraciones.find((c) => c.nombre === 'min.insync.replicas')?.valor ?? null,
  );
  protected readonly topicosDelGrupo = computed(() => Object.keys(this.grupo()?.lagPorTopico ?? {}));
  protected readonly grupoDetenido = computed(() => ['EMPTY', 'DEAD'].includes(this.grupo()?.estado ?? ''));

  protected readonly nuevo = new FormGroup({
    nombre: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[a-zA-Z0-9._-]{1,249}$/)],
    }),
    particiones: new FormControl(3, { nonNullable: true, validators: [Validators.required, Validators.min(1), Validators.max(50)] }),
    replicas: new FormControl(3, { nonNullable: true, validators: [Validators.required, Validators.min(1), Validators.max(5)] }),
    politica: new FormControl('delete', { nonNullable: true }),
    dias: new FormControl(7, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] }),
  });
  protected readonly diasRetencion = new FormControl<number | null>(null, [Validators.min(0.01)]);
  protected readonly totalParticiones = new FormControl<number | null>(null, [Validators.min(1)]);

  ngOnInit(): void {
    this.cargar();
    // Refresco silencioso: el lag de los consumer groups cambia solo.
    this.enVivo.respaldo$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => this.cargar(true));
    this.enVivo.actividad$.pipe(takeUntilDestroyed(this.destruir)).subscribe(() => this.cargar(true));
  }

  protected cargar(silencioso = false): void {
    if (!silencioso) this.cargando.set(true);
    this.errorKafka.set(null);
    this.errorRabbit.set(null);
    // Cada parte con su propio error: si Kafka no responde, RabbitMQ se ve igual.
    forkJoin({
      cluster: this.service.cluster().pipe(
        catchError((e: unknown) => {
          this.errorKafka.set(mensajeMensajeria(e, 'leer el cluster de Kafka'));
          return of(null);
        }),
      ),
      topicos: this.service.topicos().pipe(catchError(() => of([] as ResumenTopico[]))),
      grupos: this.service.grupos().pipe(catchError(() => of([] as ResumenGrupo[]))),
      colas: this.service.colas().pipe(
        catchError((e: unknown) => {
          this.errorRabbit.set(mensajeMensajeria(e, 'leer las colas de RabbitMQ'));
          return of([] as EstadoCola[]);
        }),
      ),
    }).subscribe(({ cluster, topicos, grupos, colas }) => {
      this.cluster.set(cluster);
      this.topicos.set(topicos);
      this.grupos.set(grupos);
      this.colas.set(colas);
      if (!silencioso) this.cargando.set(false);
    });
  }

  protected verTopico(nombre: string): void {
    this.service.topico(nombre).subscribe({
      next: (t) => {
        this.topico.set(t);
        this.diasRetencion.setValue(null);
        this.totalParticiones.setValue(t.particiones.length + 1);
      },
      error: (e: unknown) => this.avisar(mensajeMensajeria(e, 'leer el tópico')),
    });
  }

  protected crear(): void {
    if (this.nuevo.invalid) return;
    const v = this.nuevo.getRawValue();
    this.ejecutar(
      this.service.crearTopico({
        nombre: v.nombre.trim(),
        particiones: v.particiones,
        replicas: v.replicas,
        configuraciones: {
          'cleanup.policy': v.politica,
          'retention.ms': String(Math.round(v.dias * 24 * 60 * 60 * 1000)),
          'min.insync.replicas': String(Math.min(2, v.replicas)),
        },
      }),
      `Tópico ${v.nombre} creado.`,
      (t) => {
        this.topico.set(t as DetalleTopico);
        this.nuevo.reset({ nombre: '', particiones: 3, replicas: 3, politica: 'delete', dias: 7 });
      },
    );
  }

  protected cambiarRetencion(): void {
    const t = this.topico();
    const dias = this.diasRetencion.value;
    if (!t || !dias || this.diasRetencion.invalid) return;
    this.ejecutar(this.service.cambiarRetencion(t.nombre, dias), `Retención de ${t.nombre}: ${dias} días.`, (d) =>
      this.topico.set(d as DetalleTopico),
    );
  }

  protected aumentarParticiones(): void {
    const t = this.topico();
    const total = this.totalParticiones.value;
    if (!t || !total) return;
    this.confirmar({
      titulo: `Aumentar particiones de ${t.nombre}`,
      texto: `Pasará de ${t.particiones.length} a ${total} particiones. Kafka no permite volver atrás, y los eventos nuevos de una misma clave pueden caer en otra partición que los antiguos.`,
      accion: 'Aumentar',
    }).subscribe((si) => {
      if (si) {
        this.ejecutar(this.service.aumentarParticiones(t.nombre, total), `${t.nombre}: ${total} particiones.`, (d) =>
          this.topico.set(d as DetalleTopico),
        );
      }
    });
  }

  protected borrar(): void {
    const t = this.topico();
    if (!t || t.protegido) return;
    this.confirmar({
      titulo: `Borrar ${t.nombre}`,
      texto: 'Se borran el tópico y todos sus mensajes. No se puede deshacer.',
      accion: 'Borrar tópico',
      escribir: t.nombre,
    }).subscribe((si) => {
      if (si) {
        this.ejecutar(this.service.borrarTopico(t.nombre), `Tópico ${t.nombre} borrado.`, () => this.topico.set(null));
      }
    });
  }

  protected verGrupo(nombre: string): void {
    this.service.grupo(nombre).subscribe({
      next: (g) => this.grupo.set(g),
      error: (e: unknown) => this.avisar(mensajeMensajeria(e, 'leer el consumer group')),
    });
  }

  protected moverOffsets(topico: string, hacia: 'INICIO' | 'FIN'): void {
    const g = this.grupo();
    if (!g) return;
    this.confirmar({
      titulo: hacia === 'INICIO' ? 'Reprocesar desde el inicio' : 'Saltar lo pendiente',
      texto:
        hacia === 'INICIO'
          ? `${g.grupo} volverá a leer todo lo que ${topico} conserva al arrancar sus consumidores.`
          : `${g.grupo} descartará los ${g.lagPorTopico[topico] ?? 0} mensajes pendientes de ${topico}.`,
      accion: hacia === 'INICIO' ? 'Reprocesar' : 'Saltar',
    }).subscribe((si) => {
      if (si) {
        this.ejecutar(this.service.moverOffsets(g.grupo, topico, hacia), `Offsets de ${g.grupo} movidos.`, (d) =>
          this.grupo.set(d as DetalleGrupo),
        );
      }
    });
  }

  protected verMuertos(cola: EstadoCola): void {
    this.service.mensajes(cola.dlq, 10).subscribe({
      next: (mensajes) => this.muertos.set({ cola: cola.dlq, mensajes }),
      error: (e: unknown) => this.avisar(mensajeMensajeria(e, 'leer la DLQ')),
    });
  }

  protected reprocesar(cola: EstadoCola): void {
    this.ejecutar(this.service.reprocesar(cola.dlq), `Mensajes de ${cola.dlq} devueltos a su cola.`, () => {
      this.muertos.set(null);
      this.service.colas().subscribe({ next: (c) => this.colas.set(c), error: () => undefined });
    });
  }

  protected vaciar(cola: EstadoCola): void {
    this.confirmar({
      titulo: `Vaciar ${cola.dlq}`,
      texto: `Se descartan ${cola.mensajesMuertos} mensaje(s) muerto(s). No se puede deshacer.`,
      accion: 'Vaciar',
      escribir: cola.dlq,
    }).subscribe((si) => {
      if (si) {
        this.ejecutar(this.service.vaciar(cola.dlq), `${cola.dlq} vaciada.`, () => {
          this.muertos.set(null);
          this.service.colas().subscribe({ next: (c) => this.colas.set(c), error: () => undefined });
        });
      }
    });
  }

  private confirmar(datos: DatosConfirmar): Observable<boolean | undefined> {
    return this.dialogo.open<ConfirmarDialog, DatosConfirmar, boolean>(ConfirmarDialog, { data: datos }).afterClosed();
  }

  private ejecutar<T>(operacion: Observable<T>, exito: string, despues: (r: T) => void): void {
    this.trabajando.set(true);
    operacion.subscribe({
      next: (r) => {
        this.trabajando.set(false);
        this.avisar(exito);
        despues(r);
        this.service.topicos().subscribe({ next: (t) => this.topicos.set(t), error: () => undefined });
      },
      error: (e: unknown) => {
        this.trabajando.set(false);
        this.avisar(mensajeMensajeria(e, 'completar la operación'));
      },
    });
  }

  private avisar(texto: string): void {
    this.aviso.open(texto, 'Cerrar', { duration: 6000 });
  }
}
