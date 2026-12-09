import { interpretarBloqueSse, urlDelCanal } from './en-vivo.service';

describe('interpretarBloqueSse', () => {
  it('lee el nombre del evento y sus datos JSON', () => {
    expect(interpretarBloqueSse('event:actividad\ndata:{"ordenId":5,"estadoNuevo":"POR_REASIGNAR"}')).toEqual({
      evento: 'actividad',
      datos: { ordenId: 5, estadoNuevo: 'POR_REASIGNAR' },
    });
  });

  it('acepta el espacio despues de los dos puntos y datos en varias lineas', () => {
    expect(interpretarBloqueSse('event: alerta\ndata: {"tipo":\ndata: "SIN_TECNICO"}')?.datos).toEqual({
      tipo: 'SIN_TECNICO',
    });
  });

  it('ignora los latidos y lo que no es JSON', () => {
    expect(interpretarBloqueSse(':latido')).toBeNull();
    expect(interpretarBloqueSse('event:actividad\ndata:{roto')).toBeNull();
  });
});

describe('urlDelCanal', () => {
  const API = 'https://api.ejemplo.com';

  it('usa el canalUrl de la configuracion, sin la barra final', () => {
    expect(urlDelCanal({ canalUrl: 'https://abc.execute-api.us-east-1.amazonaws.com/prod/' }, API)).toBe(
      'https://abc.execute-api.us-east-1.amazonaws.com/prod',
    );
  });

  it('sin configuracion, vacia o invalida, va por la misma direccion que la API', () => {
    expect(urlDelCanal(null, API)).toBe(API);
    expect(urlDelCanal({}, API)).toBe(API);
    expect(urlDelCanal({ canalUrl: '' }, API)).toBe(API);
    expect(urlDelCanal({ canalUrl: '   ' }, API)).toBe(API);
    expect(urlDelCanal({ canalUrl: 'javascript:alert(1)' }, API)).toBe(API);
    expect(urlDelCanal({ canalUrl: 42 }, API)).toBe(API);
  });
});
