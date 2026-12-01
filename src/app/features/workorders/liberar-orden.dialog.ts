import { Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { Orden, OrdenesService, mensajeOrdenes } from './ordenes.service';

export interface DatosLiberacion {
  orden: Orden;
  /** true si la libera el supervisor (en nombre del tecnico) y no el propio tecnico. */
  porGestion?: boolean;
}

/** Motivos frecuentes, para no escribir lo mismo cada vez. */
const MOTIVOS = ['Falla del vehículo', 'Problema de salud', 'Falta un repuesto', 'Emergencia en otra orden', 'Accidente en la ruta'];

/**
 * El tecnico no puede seguir con la orden (en camino o ya trabajando). El
 * motivo es obligatorio: es lo que el supervisor necesita para reasignarla.
 * La orden queda Por reasignar y deja de aparecer en sus ordenes.
 */
@Component({
  selector: 'app-liberar-orden',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatChipsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ datos.porGestion ? 'Liberar' : 'No puedo seguir con' }} la orden #{{ datos.orden.id }}</h2>
    @if (guardando()) {
      <mat-progress-bar mode="indeterminate" />
    }
    <mat-dialog-content>
      <p class="texto-suave ayuda">
        La orden queda <b>Por reasignar</b>{{ datos.porGestion ? '' : ' y sale de tus órdenes' }}. El supervisor
        recibe una alerta al instante y el cliente sabe que se le asignará otro técnico (el motivo no se le muestra).
      </p>
      <mat-chip-listbox aria-label="Motivos frecuentes" class="motivos">
        @for (m of motivos; track m) {
          <mat-chip-option (click)="motivo.setValue(m)" [selected]="motivo.value === m">{{ m }}</mat-chip-option>
        }
      </mat-chip-listbox>
      <mat-form-field appearance="outline" class="campo">
        <mat-label>Motivo</mat-label>
        <textarea matInput [formControl]="motivo" rows="3" maxlength="500" required
                  placeholder="Qué pasó y, si sabes, cuándo podría retomarse"></textarea>
        @if (motivo.hasError('required') && motivo.touched) {
          <mat-error>Indica el motivo.</mat-error>
        } @else if (motivo.hasError('minlength')) {
          <mat-error>Cuéntalo en al menos 5 caracteres.</mat-error>
        }
        <mat-hint align="end">{{ motivo.value.length }}/500</mat-hint>
      </mat-form-field>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close [disabled]="guardando()">Volver</button>
      <button mat-flat-button type="button" (click)="liberar()" [disabled]="motivo.invalid || guardando()">
        <mat-icon>assignment_return</mat-icon>
        Liberar orden
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .campo { width: 100%; }
      .ayuda { margin: 0 0 12px; }
      .motivos { display: block; margin-bottom: 12px; }
      .error { color: var(--df-peligro); margin: 0; }
      mat-dialog-content { min-width: min(480px, 80vw); }
    `,
  ],
})
export class LiberarOrdenDialog {
  protected readonly datos = inject<DatosLiberacion>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<LiberarOrdenDialog, Orden>);
  private readonly ordenes = inject(OrdenesService);

  protected readonly motivos = MOTIVOS;
  protected readonly motivo = new FormControl<string>('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(5), Validators.maxLength(500)],
  });
  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);

  protected liberar(): void {
    if (this.motivo.invalid) return;
    this.guardando.set(true);
    this.error.set(null);
    this.ordenes.liberar(this.datos.orden.id, this.motivo.value, this.datos.orden.version).subscribe({
      next: (orden) => this.ref.close(orden),
      error: (e: unknown) => {
        this.error.set(mensajeOrdenes(e, 'liberar la orden'));
        this.guardando.set(false);
      },
    });
  }
}
