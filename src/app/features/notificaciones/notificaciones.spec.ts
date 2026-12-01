import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { enVivoDePrueba } from '../../../testing/en-vivo-doble';

import { Notificaciones } from './notificaciones';
import { environment } from '../../../environments/environment';
import { provideRouter } from '@angular/router';

describe('Notificaciones', () => {
  let fixture: ComponentFixture<Notificaciones>;
  let http: HttpTestingController;
  const base = environment.apiUrl;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Notificaciones],
      providers: [enVivoDePrueba().proveedor, provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(Notificaciones);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(`${base}/api/avisos`).flush([
      { ordenId: 7, tipoEvento: 'CREADA', mensaje: 'Orden creada', empresaId: 1, fechaEvento: '2026-10-01T10:00:00', fechaAviso: '2026-10-01T10:00:05' },
      { ordenId: 8, tipoEvento: 'CERRADA', mensaje: 'Orden cerrada', empresaId: 1, fechaEvento: '2026-10-20T10:00:00', fechaAviso: '2026-10-20T10:00:05' },
    ]);
    http.expectOne(`${base}/api/avisos/sla`).flush([
      { ordenId: 9, tipo: 'SIN_TECNICO', severidad: 'ALTA', activa: true, mensaje: '[ALTA] La orden #9 quedo sin tecnico.',
        empresaId: 1, detectadaEn: '2026-10-20T11:00:00Z', avisadoEn: '2026-10-20T11:00:01Z' },
    ]);
    http.expectOne(`${base}/api/avisos/stock`).flush([
      { repuestoId: 1, sku: 'BRK-16A', mensaje: 'Stock bajo mínimo', empresaId: 1, fechaAviso: '2026-10-15T09:00:00' },
    ]);
    fixture.detectChanges();
  });

  it('muestra las alertas de SLA con su severidad y enlace a la orden', () => {
    const texto = fixture.nativeElement.textContent as string;
    expect(texto).toContain('Alertas de SLA');
    expect(texto).toContain('La orden #9 quedo sin tecnico.');
    expect(texto).toContain('ALTA');
  });

  afterEach(() => http.verify());

  it('muestra los dos tipos de aviso, el más reciente primero', () => {
    const c = fixture.componentInstance as any;
    expect(c.avisosVisibles().map((a: any) => a.ordenId)).toEqual([8, 7]);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('BRK-16A');
  });

  it('filtra por tipo de evento, texto y fechas', () => {
    const c = fixture.componentInstance as any;
    c.tipo.set('CREADA');
    expect(c.avisosVisibles().map((a: any) => a.ordenId)).toEqual([7]);
    c.limpiar();
    c.texto.set('#8');
    expect(c.avisosVisibles().map((a: any) => a.ordenId)).toEqual([8]);
    c.limpiar();
    c.desde.set('2026-10-10');
    expect(c.avisosVisibles().map((a: any) => a.ordenId)).toEqual([8]);
    expect(c.stockVisibles()).toHaveLength(1);
  });

  it('si /api/avisos/stock falla, los avisos de órdenes se muestran igual', () => {
    const c = fixture.componentInstance as any;
    c.cargar();
    http.expectOne(`${base}/api/avisos`).flush([
      { ordenId: 6, tipoEvento: 'CREADA', mensaje: 'Se creo la orden #6.', empresaId: 1, fechaEvento: '2026-10-25T22:31:23', fechaAviso: '2026-10-25T22:31:23' },
    ]);
    http.expectOne(`${base}/api/avisos/sla`).flush([]);
    http.expectOne(`${base}/api/avisos/stock`).flush({ error: 'ruta_no_encontrada' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(c.avisosVisibles().map((a: any) => a.ordenId)).toEqual([6]);
    expect(c.error()).toBeNull();
    expect(c.errorStock()).toContain('no están disponibles');
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Se creo la orden #6.');
  });
});
