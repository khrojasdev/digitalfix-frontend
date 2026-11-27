import { Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface DatosConfirmar {
  titulo: string;
  texto: string;
  accion: string;
  /** Si se indica, hay que escribirlo para poder confirmar (por ejemplo, el nombre del topico). */
  escribir?: string;
}

/** Confirmacion de una operacion delicada; devuelve true al confirmar. */
@Component({
  selector: 'app-confirmar',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>{{ datos.titulo }}</h2>
    <mat-dialog-content>
      <p>{{ datos.texto }}</p>
      @if (datos.escribir) {
        <mat-form-field appearance="outline" class="campo">
          <mat-label>Escribe {{ datos.escribir }} para confirmar</mat-label>
          <input matInput [formControl]="texto" autocomplete="off" />
        </mat-form-field>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [mat-dialog-close]="false">Volver</button>
      <button mat-flat-button type="button" [mat-dialog-close]="true"
              [disabled]="!!datos.escribir && texto.value !== datos.escribir">
        {{ datos.accion }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`.campo { width: 100%; } mat-dialog-content { min-width: min(440px, 80vw); }`],
})
export class ConfirmarDialog {
  protected readonly datos = inject<DatosConfirmar>(MAT_DIALOG_DATA);
  protected readonly texto = new FormControl('', { nonNullable: true });
}
